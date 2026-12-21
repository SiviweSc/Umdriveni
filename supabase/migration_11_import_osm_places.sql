-- v25: import named places (schools, shops, churches, garages, entertainment, clinics…) from an
-- OpenStreetMap Overpass JSON response held in net._http_response, skipping duplicates.
create or replace function private.import_osm_places(p_response_id bigint)
returns int language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  with els as (
    select e->'tags' t, coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8) lat,
           coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8) lng
    from net._http_response r, json_array_elements((r.content::json)->'elements') e
    where r.id = p_response_id
  ), m as (
    select trim(t->>'name') name, lat, lng,
      case
        when t->>'place' is not null then 'Village / area'
        when t->>'amenity' in ('school','college','university','kindergarten') then 'School'
        when t->>'amenity' = 'place_of_worship' then 'Church'
        when t->>'amenity' = 'fuel' then 'Filling station'
        when t->>'amenity' = 'car_wash' or t->>'shop' in ('car_repair','car','tyres','car_parts') then 'Car wash / garage'
        when t->>'amenity' = 'bank' then 'Bank / ATM'
        when t->>'amenity' = 'pharmacy' or t->>'shop' = 'chemist' then 'Pharmacy'
        when t->>'amenity' in ('clinic','hospital','doctors') then 'Clinic / hospital'
        when t->>'amenity' = 'police' then 'Police station'
        when t->>'amenity' in ('restaurant','cafe') then 'Restaurant / café'
        when t->>'amenity' = 'fast_food' then 'Takeaway'
        when t->>'amenity' in ('bar','pub','nightclub','events_venue') then 'Entertainment / bar'
        when t->>'amenity' = 'post_office' then 'Post office'
        when t->>'amenity' in ('townhall','courthouse','library','community_centre','social_facility') then 'Government office'
        when t->>'amenity' in ('bus_station','taxi') then 'Taxi rank'
        when t->>'shop' = 'supermarket' then 'Supermarket'
        when t->>'shop' = 'mall' then 'Shopping centre'
        when t->>'amenity' = 'marketplace' or t->>'shop' is not null then 'Shop'
        when t->>'leisure' is not null then 'Sports / park'
        when t->>'tourism' in ('hotel','guest_house','motel','chalet','camp_site') then 'Hotel / guest house'
        when t->>'office' = 'government' then 'Government office'
        when t->>'office' is not null then 'Business'
        else 'Other' end category,
      coalesce(t->>'amenity' in ('hospital','bus_station','taxi','fuel') or t->>'shop' in ('supermarket','mall'), false) popular,
      concat_ws(', ', t->>'alt_name', t->>'brand', t->>'old_name') aliases
    from els where t->>'name' is not null and lat is not null
  ), d as (  -- one row per name within ~200 m
    select distinct on (lower(name), round(lat::numeric, 2), round(lng::numeric, 2)) * from m
    where public.region_of(lat, lng) is not null and length(name) between 2 and 80
  ), ins as (
    insert into places (name, category, aliases, lat, lng, popular, active)
    select d.name, d.category, d.aliases, d.lat, d.lng, d.popular, true from d
    where not exists (
      select 1 from places p
      where (lower(p.name) = lower(d.name) and abs(p.lat - d.lat) < 0.004 and abs(p.lng - d.lng) < 0.004)
         or (abs(p.lat - d.lat) < 0.0003 and abs(p.lng - d.lng) < 0.0003 and lower(p.name) like '%' || lower(split_part(d.name, ' ', 1)) || '%'))
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;
revoke all on function private.import_osm_places(bigint) from public, anon, authenticated;
