'use client';
// The rider's live safety selfie: taken with the front camera only (no gallery), with a face check and a blink to
// show it's a real person in front of the phone, not a photo. It is NOT the profile picture: it's private and only the
// rider's driver (during the trip) and the Umdriveni office can see it. Saved once; the office can reset it.
import { track } from '@/lib/track';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mark } from '@/components/Mark';
import { Icon } from '@/components/Icon';
import { errorText, supabase } from '@/lib/supabase';
import { signOutEverywhere } from '@/lib/session';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type Step = 'intro' | 'camera' | 'preview' | 'saving';
type Landmarker = { detectForVideo: (v: HTMLVideoElement, t: number) => { faceLandmarks: { x: number; y: number }[][]; faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[] }; close: () => void };

export function SafetySelfie({ uid, name, onDone }: { uid: string; name: string; onDone: () => void }) {
  const [step, setStep] = useState<Step>('intro');
  const [hint, setHint] = useState('Starting the camera…');
  const [err, setErr] = useState('');
  const [shot, setShot] = useState<{ url: string; blob: Blob; live: boolean } | null>(null);
  const [manual, setManual] = useState(false); // face check couldn't load: take the photo by button
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const lm = useRef<Landmarker | null>(null);
  const raf = useRef(0);
  const blink = useRef<'open' | 'closed'>('open');
  const first = name.split(' ')[0] || 'there';

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
  }, []);
  useEffect(() => () => { stop(); lm.current?.close(); }, [stop]);

  function grab(live: boolean) {
    const v = video.current; if (!v || !v.videoWidth) return;
    const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (!b) return; stop(); setShot({ url: URL.createObjectURL(b), blob: b, live }); setStep('preview'); }, 'image/jpeg', 0.85);
  }

  async function openCamera() {
    setErr(''); setStep('camera'); setHint('Starting the camera…'); setManual(false); blink.current = 'open';
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false });
    } catch {
      setStep('intro');
      setErr('We need your camera for the safety selfie. Allow camera access for umdriveni.app in your browser settings, then try again.');
      return;
    }
    const v = video.current!; v.srcObject = stream.current; await v.play().catch(() => {});
    setHint('Loading the face check…');
    // the face check: if it can't load (slow network), fall back to a plain camera photo the office checks by eye
    const fallback = setTimeout(() => { if (!lm.current) { setManual(true); setHint('Look straight at the camera and tap the button'); } }, 15000);
    try {
      if (!lm.current) {
        const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
        const files = await FilesetResolver.forVisionTasks(WASM);
        lm.current = await FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true,
        }) as unknown as Landmarker;
      }
    } catch { clearTimeout(fallback); setManual(true); setHint('Look straight at the camera and tap the button'); return; }
    clearTimeout(fallback);
    if (!stream.current) return;
    setManual(false);
    const loop = () => {
      const vid = video.current;
      if (!vid || !stream.current || !lm.current) return;
      if (vid.readyState >= 2) {
        const res = lm.current.detectForVideo(vid, performance.now());
        const faces = res.faceLandmarks ?? [];
        if (faces.length === 0) { setHint('Put your face inside the oval'); blink.current = 'open'; }
        else if (faces.length > 1) { setHint('Only your face, please'); blink.current = 'open'; }
        else {
          const f0 = faces.at(0) ?? [], xs = f0.map((p) => p.x), ys = f0.map((p) => p.y);
          const w = Math.max(...xs) - Math.min(...xs), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
          const cats = res.faceBlendshapes?.[0]?.categories ?? [];
          const score = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
          const shut = Math.min(score('eyeBlinkLeft'), score('eyeBlinkRight'));
          if (w < 0.3) { setHint('Move a little closer'); blink.current = 'open'; }
          else if (Math.abs(cx - 0.5) > 0.15 || Math.abs(cy - 0.47) > 0.18) { setHint('Centre your face in the oval'); blink.current = 'open'; }
          else if (blink.current === 'open') { setHint('Great. Now blink slowly'); if (shut > 0.55) blink.current = 'closed'; }
          else if (shut < 0.25) { setHint('Got it!'); grab(true); return; }
        }
      }
      raf.current = requestAnimationFrame(loop);
    };
    setHint('Put your face inside the oval');
    raf.current = requestAnimationFrame(loop);
  }

  async function save() {
    if (!shot) return;
    setStep('saving'); setErr('');
    const sb = supabase();
    const path = `${uid}/face-${Date.now()}.jpg`;
    const up = await sb.storage.from('rider-faces').upload(path, shot.blob, { contentType: 'image/jpeg' });
    if (up.error) { setErr(errorText(up.error)); setStep('preview'); return; }
    const { error } = await sb.rpc('set_face_photo', { p_path: path, p_live: shot.live });
    if (error) { setErr(errorText(error)); setStep('preview'); return; }
    track('selfie_done', { live: shot.live ? 1 : 0 });
    onDone();
  }

  return (
    <div className="auth"><div className="auth-card verify selfie">
      <Mark />
      {step === 'intro' && <>
        <div className="verify-ico"><Icon name="shield" size={30} /></div>
        <h2>{first}, take your safety selfie</h2>
        <p className="muted">To protect our drivers, every rider takes one live selfie with the camera. <b>This is not your profile picture.</b> It&apos;s a private safety photo that only your driver sees during your trip, and the Umdriveni office.</p>
        <ul className="selfie-tips">
          <li><Icon name="check" size={16} /> Good light, face the camera</li>
          <li><Icon name="check" size={16} /> No hat, cap or sunglasses</li>
          <li><Icon name="check" size={16} /> Just you in the photo</li>
          <li><Icon name="check" size={16} /> You&apos;ll be asked to blink once</li>
        </ul>
        {err && <p className="err">{err}</p>}
        <button className="btn lg block" style={{ marginTop: 16 }} onClick={openCamera}><Icon name="camera" size={18} /> Open camera</button>
        <p className="tiny muted" style={{ marginTop: 10 }}>Photos from your gallery can&apos;t be used. You only do this once.</p>
      </>}
      {/* one video element for the whole screen, so the camera stream stays attached */}
      <div className="selfie-cam" hidden={step !== 'camera'}>
        <video ref={video} playsInline muted autoPlay />
        <div className="selfie-oval" />
      </div>
      {step === 'camera' && <>
        <p className="selfie-hint" aria-live="polite">{hint}</p>
        {manual && <button className="btn lg block" onClick={() => grab(false)}><Icon name="camera" size={18} /> Take photo</button>}
        <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { stop(); setStep('intro'); }}>Cancel</button>
      </>}
      {(step === 'preview' || step === 'saving') && shot && <>
        <h2>Is this clear?</h2>
        <p className="muted">Your driver uses it to check it&apos;s you before you get in.</p>
        <img className="selfie-shot" src={shot.url} alt="Your safety selfie" />
        {err && <p className="err">{err}</p>}
        <button className="btn lg block" style={{ marginTop: 14 }} disabled={step === 'saving'} onClick={save}>{step === 'saving' ? 'Saving…' : 'Use this photo'}</button>
        <button className="btn ghost block" style={{ marginTop: 8 }} disabled={step === 'saving'} onClick={() => { URL.revokeObjectURL(shot.url); setShot(null); openCamera(); }}>Retake</button>
      </>}
      <p className="tiny muted" style={{ marginTop: 22 }}>Trouble with the camera? WhatsApp the office on 064 530 9892.</p>
      <button className="link small" style={{ marginTop: 6 }} onClick={() => { stop(); signOutEverywhere(); }}>Sign out</button>
    </div></div>
  );
}
