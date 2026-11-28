/**
 * The address a request came from, as far as the deployment's proxy reports it.
 *
 * `x-forwarded-for` is a list the client can seed: the first entry is often the
 * client's own claim, and only the hop the nearest proxy appended is a fact. So
 * the last entry is the one used — a deployment must terminate at a proxy that
 * appends or overwrites the header. An entry that is not an address is not a
 * key, and a caller we cannot name shares one budget instead of inventing one.
 */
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
