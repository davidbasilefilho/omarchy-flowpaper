/** How long to wait before each new try, in milliseconds. */
const WAITS = [500, 1000, 2000, 4000, 8000]

/** Downloads something, and tries again when the server is too busy. */
export async function get(url: string): Promise<Response> {
  let response = await fetch(url)
  for (const wait of WAITS) {
    if (response.status !== 429 && response.status < 500) break
    await Bun.sleep(wait)
    response = await fetch(url)
  }
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response
}
