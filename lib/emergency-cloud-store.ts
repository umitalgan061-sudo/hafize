/** Dedicated stop-control record. A missing marker is not proof that automation may run. */
export type CloudEmergencyRecord = { readonly revision: string; readonly engagedAt: number | null };
export type CloudEmergencyStore = {
  read(): Promise<CloudEmergencyRecord | null>;
  /** Conditional append; return only after verified readback of the newly committed state. */
  write(expected: string | null, engagedAt: number | null): Promise<CloudEmergencyRecord>;
};
