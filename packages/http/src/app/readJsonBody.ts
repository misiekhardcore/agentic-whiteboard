export async function readJsonBody(request: { json(): Promise<unknown> }): Promise<unknown> {
  return request.json().catch(() => null);
}
