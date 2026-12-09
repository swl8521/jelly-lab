import type { LunarMineral } from "../shared/lunarMinerals";

export function MineralIcon({ kind }: { kind: LunarMineral["id"] }) {
  return <svg viewBox="0 0 96 96" aria-hidden="true" className="mineral-icon" data-kind={kind}>
    <ellipse cx="48" cy="77" rx="34" ry="7" fill="#352c32" opacity="0.1" />
    <g stroke="#74756e" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M13 58 23 36 43 25 66 29 81 47 84 64 67 77 35 80 17 70Z" fill="#989990" />
      <path d="M23 36 43 25 66 29 61 48 35 54 13 58Z" fill="#b8b8ab" />
      <path d="M61 48 81 47 84 64 67 77 54 66Z" fill="#777b74" />
      <path d="M13 58 35 54 54 66 67 77 35 80 17 70Z" fill="#8a8c83" />
    </g>
  </svg>;
}
