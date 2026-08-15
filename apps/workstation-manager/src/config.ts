export interface WorkstationManagerConfig {
  readonly host: string;
  readonly port: number;
  readonly token: string;
}

export function loadWorkstationManagerConfig(
  source: Readonly<Record<string, string | undefined>> = process.env,
): WorkstationManagerConfig {
  const host = source.WORKSTATION_MANAGER_HOST ?? "127.0.0.1";
  const rawPort = source.WORKSTATION_MANAGER_PORT ?? "1125";
  const token = source.WORKSTATION_MANAGER_SECRET;
  if (!host.trim()) throw new Error("WORKSTATION_MANAGER_HOST is invalid");
  if (!/^\d+$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65_535)
    throw new Error("WORKSTATION_MANAGER_PORT is invalid");
  if (!token || token.length < 32)
    throw new Error(
      "WORKSTATION_MANAGER_SECRET must contain at least 32 characters",
    );
  return Object.freeze({ host, port: Number(rawPort), token });
}
