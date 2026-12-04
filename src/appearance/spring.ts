export type Spring = { x: number; v: number; target: number; at: number };
// Exact underdamped solution. The same press travels the same distance at any display rate.
export function advance(s: Spring, time: number) {
  if (time <= s.at) return;
  const dt = (time - s.at) / 1000,
    decay = 24,
    omega = 18;
  const d = s.x - s.target,
    b = (s.v + decay * d) / omega,
    c = Math.cos(omega * dt),
    sn = Math.sin(omega * dt),
    e = Math.exp(-decay * dt);
  s.x = s.target + e * (d * c + b * sn);
  s.v = e * ((b * omega - decay * d) * c - (d * omega + decay * b) * sn);
  s.at = time;
}
