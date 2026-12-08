import type { Metadata } from 'next';
import { ContractText } from '@/components/Contract';
import { CONTRACT_TITLE, CONTRACT_VERSION } from '@/lib/contract';

export const metadata: Metadata = {
  title: `${CONTRACT_TITLE} · Umdriveni`,
  description: 'The Umdriveni Driver Service Agreement and Suspension & Removal Policy that every Umdriveni driver signs.',
};

/** Public copy of the driver service agreement + suspension policy, to share before signing (and print). */
export default function DriverAgreementPage() {
  return (
    <main className="doc-page">
      <p className="tiny muted"><a className="link" href="/">Umdriveni</a> · for drivers</p>
      <h1>{CONTRACT_TITLE}</h1>
      <p className="muted small">Version {CONTRACT_VERSION}. Drivers read and sign this in the Umdriveni driver app before they can go online. Questions? WhatsApp 064 530 9892.</p>
      <ContractText />
    </main>
  );
}
