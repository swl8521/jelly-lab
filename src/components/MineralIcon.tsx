import type { LunarMineral } from "../shared/lunarMinerals";

/** Small vector specimens matching the colours and silhouettes of the world meshes. */
export function MineralIcon({ kind }: { kind: LunarMineral["id"] }) {
  return <svg viewBox="0 0 96 96" aria-hidden="true" className="mineral-icon">
    <ellipse cx="48" cy="79" rx="32" ry="6" fill="#352c32" opacity="0.08" />
    {kind === "plagioclase" && <g stroke="#b4afa3" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M24 70 28 21 40 13 53 23 49 72 36 81Z" fill="#e0ddd4" />
      <path d="M28 21 40 13 53 23 40 31Z" fill="#fffaf0" />
      <path d="M40 31 53 23 49 72 36 81Z" fill="#bdbbb6" />
      <path d="M44 73 57 29 70 26 78 39 65 78 54 83Z" fill="#e8e5db" />
      <path d="M57 29 70 26 78 39 65 42Z" fill="#fffaf0" />
      <path d="M65 42 78 39 65 78 54 83Z" fill="#c8c7c4" />
      <path d="M15 70 20 47 32 44 39 56 34 79 24 83Z" fill="#f0ece2" />
    </g>}
    {kind === "pyroxene" && <g stroke="#35483e" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M21 69 25 29 40 18 57 30 56 70 40 82Z" fill="#52695a" />
      <path d="M25 29 40 18 57 30 40 40Z" fill="#809985" />
      <path d="M40 40 57 30 56 70 40 82Z" fill="#354a40" />
      <path d="M48 74 57 44 70 38 81 51 72 77 61 84Z" fill="#647e69" />
      <path d="M57 44 70 38 81 51 67 56Z" fill="#91a88d" />
      <path d="M67 56 81 51 72 77 61 84Z" fill="#425b4c" />
      <path d="M14 74 20 56 31 52 37 65 31 81Z" fill="#485a50" />
    </g>}
    {kind === "olivine" && <g stroke="#71813b" strokeWidth="1" strokeLinejoin="round">
      <path d="M14 62 21 46 38 43 47 60 36 76 21 78Z" fill="#a8b75f" />
      <path d="M21 46 38 43 31 61 14 62Z" fill="#d6df94" />
      <path d="M36 76 47 60 31 61 21 78Z" fill="#7c913f" />
      <path d="M34 43 38 23 55 17 68 33 61 56 44 63Z" fill="#a6b750" />
      <path d="M38 23 55 17 54 37 34 43Z" fill="#d9e697" />
      <path d="M54 37 68 33 61 56 44 63Z" fill="#81953e" />
      <path d="M49 68 58 49 76 46 85 63 75 80 58 83Z" fill="#a1b355" />
      <path d="M58 49 76 46 68 64 49 68Z" fill="#cddc80" />
      <path d="M49 68 68 64 75 80 58 83Z" fill="#81953e" />
    </g>}
    {kind === "ilmenite" && <g stroke="#42485b" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M14 64 39 49 76 55 84 67 59 82 22 77Z" fill="#555c71" />
      <path d="M14 64 39 49 76 55 51 70Z" fill="#9098b0" />
      <path d="M51 70 76 55 84 67 59 82Z" fill="#3d4458" />
      <path d="M21 47 47 33 78 41 77 53 51 67 23 59Z" fill="#636b81" />
      <path d="M21 47 47 33 78 41 51 55Z" fill="#a6acc2" />
      <path d="M51 55 78 41 77 53 51 67Z" fill="#42495f" />
      <path d="M30 34 49 23 71 29 74 39 54 50 32 44Z" fill="#656c83" />
      <path d="M30 34 49 23 71 29 51 40Z" fill="#bbc1d5" />
    </g>}
  </svg>;
}
