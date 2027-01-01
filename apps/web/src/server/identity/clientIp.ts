const MAX_ADDRESS_LENGTH = 45;
const ADDRESS = /^[0-9a-f:.%[\]]+$/i;

function usableAddress(value: string): string | null {
  const address = value.trim();
  if (address.length === 0 || address.length > MAX_ADDRESS_LENGTH) return null;
  return ADDRESS.test(address) ? address : null;
}

export function clientIp(headers: Headers): string {
  const nearest = headers.get("x-forwarded-for")?.split(",").at(-1);
  const forwarded = nearest === undefined ? null : usableAddress(nearest);
  if (forwarded !== null) return forwarded;

  const direct = headers.get("x-real-ip");
  const real = direct === null ? null : usableAddress(direct);
  if (real !== null) return real;

  return "unknown";
}
