// Minimal ambient types for the offline country database (no published @types).
declare module 'geoip-country' {
  interface CountryLookup {
    country: string;
    name?: string;
    native?: string;
    continent?: string;
    continent_name?: string;
    capital?: string;
  }
  const geoip: { lookup(ip: string): CountryLookup | null };
  export default geoip;
}
