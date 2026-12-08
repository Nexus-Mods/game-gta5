/** The two releases of GTA V on PC. */
export const Edition = {
  Legacy: "legacy",
  Enhanced: "enhanced",
} as const;
export type Edition = (typeof Edition)[keyof typeof Edition];
