/**
 * Clinical pictures for the Pictures tab of On examination, drawn for this app
 * as line art so they print sharply in black. Schematic only: they show where a
 * finding is, not its size. The strings are constants, so the pad and print can
 * place them as markup safely. The patient's right is on the viewer's left.
 */
export type Drawing = { title: string; svg: string; w: number; h: number };

const draw = (title: string, w: number, h: number, body: string): Drawing => ({
  title,
  w,
  h,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="none" stroke="#222" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`,
});

const text = (x: number, y: number, t: string, size = 6, anchor: "start" | "middle" | "end" = "middle") =>
  `<text x="${x}" y="${y}" font-size="${size}" font-family="Arial, sans-serif" text-anchor="${anchor}" fill="#222" stroke="none">${t}</text>`;
const line = (d: string, width = 1.2) => `<path d="${d}" stroke-width="${width}"/>`;
const fine = (d: string) => line(d, 0.6);
const dashed = (d: string) => `<path d="${d}" stroke-width=".6" stroke-dasharray="2.5 2"/>`;
/** The same half on both sides of x. */
const both = (x: number, half: string) => `<g transform="translate(${x} 0)">${half}</g><g transform="translate(${x} 0) scale(-1 1)">${half}</g>`;
/** Hollow vessels that open into each other: every path in black, then every path in white, a little thinner. */
const tubes = (paths: readonly (readonly [d: string, width: number])[], wall = 1.5) =>
  paths.map(([d, w]) => `<path d="${d}" stroke-width="${w}"/>`).join("") + paths.map(([d, w]) => `<path d="${d}" stroke="#fff" stroke-width="${(w - wall).toFixed(2)}"/>`).join("");

const coronary = draw(
  "Coronary arteries",
  200,
  132,
  tubes([
    ["M88 -10V30", 15],
    ["M84 31C52 24 25 42 25 72C25 93 42 107 66 109", 5],
    ["M66 109C86 112 104 119 124 120", 3.6],
    ["M66 109C76 101 88 99 102 101", 3.4],
    ["M52 33C46 28 43 22 42 16", 2.8],
    ["M29 87C41 86 51 89 60 95", 3],
    ["M92 31C100 30 107 31 113 34", 6],
    ["M113 34C138 42 154 62 157 84C159 99 153 110 143 117", 4.8],
    ["M137 47C150 43 163 45 175 52", 3.2],
    ["M151 65C163 62 174 66 183 74", 3.2],
    ["M145 56C141 62 136 66 130 68", 2.5],
    ["M155 76C150 82 145 85 139 86", 2.5],
    ["M113 34C115 52 106 72 84 86", 4.6],
    ["M112 48C120 54 125 63 125 75", 3.2],
    ["M104 66C110 73 113 82 112 92", 3.2],
  ]) +
    text(88, 15, "Ao", 7) +
    text(14, 58, "RCA", 7.5) + text(38, 13, "Conus", 7) + text(48, 84, "AM", 7) + text(93, 96, "PLV", 7) + text(104, 126, "PDA", 7.5) +
    text(103, 25, "LM", 7.5) + text(136, 36, "LAD", 7.5) + text(181, 51, "D1", 7) + text(189, 76, "D2", 7) + text(131, 95, "Septal", 6) + text(96, 58, "LCx", 7.5) + text(126, 82, "OM1", 7) + text(113, 100, "OM2", 7),
);

const aorta = draw(
  "Aorta and bypass grafts",
  130,
  190,
  tubes([
    ["M58 62V40C58 24 86 24 86 42V128", 11],
    ["M62 30L52 18L50 4", 5], ["M54 21C44 20 34 22 24 28", 4.4],
    ["M72 28V4", 4.6],
    ["M81 31C84 24 88 22 94 22C102 22 108 25 114 30", 4.8],
    ["M86 128L68 154L62 180", 6.6], ["M86 128L104 154L110 180", 6.6], ["M68 154L78 166", 3.6], ["M104 154L94 166", 3.6],
    ["M86 104C76 104 70 106 62 110", 4], ["M86 104C96 104 102 106 110 110", 4],
  ]) +
    line("M48 60C32 62 24 76 30 90C36 102 52 108 66 104C76 100 78 86 72 74C70 66 66 61 60 60") +
    fine("M54 62C42 66 36 76 38 88M58 62C64 72 68 84 62 100M60 72C54 78 50 86 50 94") +
    // Mammary artery from the left subclavian, vein graft from the ascending aorta.
    `<path d="M100 24C102 50 88 78 66 88" stroke-dasharray="3 1.6" stroke-width="1.6"/><path d="M53 48C38 52 34 66 39 80" stroke-dasharray="1 2.2" stroke-width="1.8"/>` +
    text(20, 36, "R subclavian", 4.6, "start") + text(47, 9, "R carotid", 4.6, "end") + text(76, 9, "L carotid", 4.6, "start") + text(104, 17, "L subclavian", 4.6) +
    text(104, 58, "LIMA", 5.4, "start") + text(18, 58, "Vein graft", 5) + text(99, 88, "Aorta", 5.4, "start") + text(112, 119, "Renal", 5) + text(119, 160, "Iliac", 5.4),
);

const ribs = (x: number, ys: readonly number[]) => both(x, fine(ys.map((y, i) => `M${10 + i} ${y}C${24 + i * 2} ${y - 7} ${38 + i * 2} ${y - 3} ${45 + i * 2.2} ${y + 9}`).join("")));

const chest = draw(
  "Chest and lungs",
  160,
  136,
  ribs(80, [38, 50, 62, 74, 86]) +
    // Clavicles, trachea and main bronchi.
    both(80, line("M6 24C20 24 34 20 54 14M7 27C22 28 36 24 55 18", 0.9)) +
    line("M76 6V38M84 6V38M76 38L64 50M84 38L96 50M80 43L69 54M80 43L91 54") +
    fine("M76 12H84M76 18H84M76 24H84M76 30H84") +
    // Lungs; the left one gives way to the heart.
    `<path d="M62 20C42 20 28 48 24 84C22 98 21 106 20 116C34 104 54 102 68 107C70 92 70 74 70 58C70 40 72 22 62 20Z" stroke-width="1.6"/>` +
    `<path d="M98 20C118 20 132 48 136 84C138 98 139 106 140 116C132 109 124 107 117 107C116 92 100 80 92 66C89 48 88 22 98 20Z" stroke-width="1.6"/>` +
    line("M70 64C64 78 64 94 68 107C82 112 104 112 117 107") +
    dashed("M18 52H70M90 52H142M14 80H68M108 80H146") +
    text(8, 38, "Upper", 5) + text(8, 68, "Mid", 5) + text(8, 96, "Lower", 5) + text(88, 97, "Heart", 5.5) + text(8, 131, "R", 8) + text(152, 131, "L", 8),
);

const trunk = draw(
  "Chest and abdomen",
  130,
  160,
  both(65, line("M11 3C11 13 14 18 26 21C40 24 50 28 54 42C57 56 58 72 60 92M41 50C42 68 38 84 36 98C35 112 42 122 44 134C45 143 45 150 45 157M4 25C14 26 26 25 36 28", 1.4) + `<circle cx="22" cy="54" r="2.4" stroke-width=".9"/>` + fine("M2 70C10 78 22 90 31 100")) +
    fine("M65 30V66M63 70L65 74L67 70") +
    `<ellipse cx="65" cy="112" rx="2" ry="2.6"/>` +
    dashed("M65 78V108M65 116V150M30 112H61M69 112H101") +
    line("M30 141C42 146 54 150 65 156C76 150 88 146 100 141", 0.8) +
    // Beside the body, so a mark never covers them.
    text(14, 107, "RUQ", 5.5) + text(116, 107, "LUQ", 5.5) + text(14, 122, "RLQ", 5.5) + text(116, 122, "LLQ", 5.5) + text(10, 156, "R", 8) + text(120, 156, "L", 8),
);

const digestive = draw(
  "Digestive system",
  140,
  180,
  // Gullet and stomach.
  tubes([["M72 4V48C72 54 76 56 80 58", 6]]) +
    `<path d="M76 56C78 46 92 40 100 48C110 60 102 84 84 88C76 90 70 88 66 84C64 81 67 77 71 78C80 80 84 72 80 62Z" fill="#fff"/>` +
    // Duodenum round the head of the pancreas.
    tubes([["M66 82C54 80 50 88 52 96C54 104 66 104 74 100", 6]]) +
    `<path d="M60 92C70 86 86 92 104 80C108 84 104 90 96 93C84 98 70 100 62 97Z" fill="#eee" stroke-width=".9"/>` +
    // Liver and gall bladder.
    `<path d="M20 64C18 48 34 40 52 40C66 40 78 44 84 50C78 58 66 62 58 70C48 80 26 84 20 64Z" fill="#fff"/>` + fine("M62 41C60 50 60 58 60 68") +
    `<path d="M44 74C40 80 40 88 45 89C50 89 51 82 49 75" fill="#eee"/>` +
    // Large bowel, then the small bowel inside it.
    tubes([["M36 146C30 146 30 140 32 134V112C32 104 40 104 48 108C62 114 80 114 94 107C104 102 110 104 110 114V138C110 150 98 146 90 150C80 154 72 152 72 160V172", 10], ["M32 146C30 150 32 154 36 156", 2.8]]) +
    fine("M27.5 118H31M27.5 128H31M27.5 138H31M111 120H115M111 130H115M111 140H114M56 107V110M70 109V112M84 107V110") +
    tubes([["M36 140C46 136 44 124 54 122C62 121 60 130 68 129C76 128 74 119 84 120C94 121 96 132 86 133C76 134 74 140 64 138C56 136 50 146 58 147C66 148 74 144 84 142", 6]]) +
    text(80, 20, "Oesophagus", 5.5, "start") + text(36, 60, "Liver", 6) + text(92, 64, "Stomach", 5) + text(38, 94, "GB", 5.5, "end") + text(110, 90, "Pancreas", 5.5, "start") + text(26, 126, "Colon", 5.5, "end") + text(26, 160, "Appendix", 5, "end") + text(80, 170, "Rectum", 5.5, "start"),
);

/** Right eye: the disc is on the nose side, the viewer's right, and the macula beside it. */
const EYE =
  `<circle cx="50" cy="52" r="42" stroke-width="1.5"/><circle cx="67" cy="50" r="6.5"/><circle cx="68" cy="50" r="2.6" stroke-width=".7"/><circle cx="39" cy="54" r="5" stroke-width=".6" stroke-dasharray="1.5 1.5"/><circle cx="39" cy="54" r=".9" fill="#222"/>` +
  line("M66 45C62 30 46 24 26 34M66 55C62 72 46 80 26 70", 1.1) +
  line("M70 45C74 34 78 28 82 26M70 55C74 66 78 72 81 75", 0.9) +
  fine("M57 32C54 26 50 20 44 16M44 28C38 24 34 22 28 22M36 30C32 38 28 40 22 42M57 71C54 78 50 84 44 88M44 76C38 80 34 82 28 82M36 73C32 66 28 64 22 62M75 36C76 28 76 22 74 18M75 65C76 74 76 80 73 86M61 47C54 44 50 46 46 50M61 54C54 60 50 60 46 57");
const fundus = draw("Fundus", 210, 106, `${EYE}<g transform="matrix(-1 0 0 1 210 0)">${EYE}</g>${text(50, 104, "Right eye (OD)", 7)}${text(160, 104, "Left eye (OS)", 7)}`);

const analCanal = draw(
  "Anal canal",
  170,
  120,
  both(
    85,
    // Bowel wall, internal then external sphincter, skin.
    line("M36 4C36 24 30 36 20 48C16 56 16 80 18 100M44 4C44 26 40 38 30 50", 1.4) +
      `<path d="M30 50C24 58 24 78 25 92C28 96 32 92 32 84C33 70 34 60 30 50Z" fill="#eee"/>` +
      `<path d="M38 52C46 54 48 62 46 68C42 70 38 68 36 64ZM36 70C44 70 48 76 46 84C42 88 36 86 35 80ZM34 87C42 86 46 92 44 98C38 102 30 101 28 97Z"/>` +
      line("M44 30C56 36 66 34 78 26M42 46C54 46 66 40 78 32", 0.9) +
      line("M18 100C24 106 40 106 76 104", 1.4) +
      fine("M4 48V70M10 47V70M15 52V70"),
  ) +
    line("M67 72Q70 76 73 72Q76 76 79 72Q82 76 85 72Q88 76 91 72Q94 76 97 72Q100 76 103 72", 1) +
    fine("M103 73L140 73M118 82L140 85M131 95L140 95M128 41L140 46") +
    text(85, 20, "Rectum", 6) + text(142, 75, "Dentate", 5, "start") + text(142, 87, "Internal", 5, "start") + text(142, 97, "External", 5, "start") + text(142, 48, "Levator", 5, "start") + text(85, 114, "Anal verge", 5.5),
);

const rectum = draw(
  "Rectum",
  110,
  130,
  both(50, line("M20 4C32 18 34 44 28 66C24 80 14 88 13 100V114C16 118 24 119 38 119", 1.5)) +
    // Folds, dentate line, and the height above the anal verge.
    line("M80 36C70 36 62 38 58 42M20 52C32 50 40 52 46 58M78 68C70 66 62 68 58 72", 0.9) +
    line("M37 100Q40 104 43.5 100Q47 104 50 100Q53 104 56.5 100Q60 104 63 100") +
    dashed("M38 116H62") +
    fine("M96 116V12M94 116H98M94 84H98M94 52H98M94 20H98") +
    text(101, 118, "0", 5, "start") + text(101, 86, "5", 5, "start") + text(101, 54, "10", 5, "start") + text(101, 22, "15", 5, "start") + text(97, 8, "cm", 5) + text(50, 127, "Anal verge", 5.5),
);

const colon = draw(
  "Large bowel",
  150,
  142,
  tubes([
    ["M12 100C22 100 26 98 34 96", 6],
    ["M34 104V40C34 26 46 28 56 34C70 42 84 40 98 28C110 20 122 24 121 40V84C121 98 112 102 102 100C86 98 75 106 75 122V132", 15],
    ["M32 111C30 117 34 120 30 126", 3.6],
  ]) +
    fine("M27 50C30 52 34 52 36 50M27 64C30 66 34 66 36 64M27 78C30 80 34 80 36 78M128 50C125 52 122 52 119 50M128 64C125 66 122 66 119 64M128 78C125 80 122 80 119 78M56 27C54 31 54 34 56 37M74 32C73 36 74 40 76 43M92 24C92 29 94 32 97 34") +
    text(10, 92, "Ileum", 5.5) + text(48, 104, "Caecum", 5.5, "start") + text(46, 72, "Ascending", 5.5, "start") + text(76, 56, "Transverse", 5.5) + text(110, 72, "Descending", 5.5, "end") + text(102, 116, "Sigmoid", 5.5) + text(87, 136, "Rectum", 5.5, "start") + text(22, 134, "Appendix", 5.5) + text(6, 12, "R", 8) + text(144, 12, "L", 8),
);

/** Half a standing body, the middle at x = 0. */
const HALF_BODY =
  "M4 24C4 29 6 31 11 32C18 34 22 37 23 45C25 55 26 64 28 73C30 83 33 92 35 101C38 106 39 114 36 118C33 119 31 113 31 103C28 94 24 84 22 74C20 66 19 58 18 50C18 62 15 70 15 80C16 90 20 97 20 110C20 125 17 137 16 146C17 160 13 173 12 184C13 189 18 192 15 195H6C4 191 6 186 6 181C6 168 4 157 5 146C5 134 2 124 0 114";
const HEAD = '<ellipse cx="0" cy="13" rx="8.5" ry="11"/>';

const body = draw(
  "Body, front and back",
  180,
  212,
  `<g transform="translate(45 0)">${HEAD}</g><g transform="translate(135 0)">${HEAD}</g>` +
    both(45, line(HALF_BODY, 1.3) + fine("M3 34C8 34 14 34 18 36M4 58C9 60 14 58 16 54M7 146C9 149 12 149 14 146") + '<circle cx="3" cy="11" r=".7" fill="#222"/>') +
    fine("M43 18C44.5 19 45.5 19 47 18") + '<circle cx="45" cy="88" r="1.2" stroke-width=".8"/>' +
    both(135, line(HALF_BODY, 1.3) + fine("M7 42C13 42 15 50 10 58C7 56 6 48 7 42M0 112C6 118 15 117 18 112M7 148C9 146 12 146 14 148")) +
    dashed("M135 28V100") +
    text(45, 208, "Front", 7) + text(135, 208, "Back", 7) + text(8, 30, "R", 7) + text(82, 30, "L", 7) + text(98, 30, "L", 7) + text(172, 30, "R", 7),
);

const arteries = draw(
  "Arteries of the body",
  110,
  204,
  `<g transform="translate(55 0)">${HEAD}</g>` +
    both(55, fine(HALF_BODY)) +
    `<path d="M57 50C52 40 50 35 53 34C58 32 58 38 57 44V100" stroke-width="2.6"/>` +
    both(
      55,
      line("M1 36C3 30 4 24 4 14M2 35C10 34 17 36 20 46C22 57 24 66 26 74", 1.5) +
        line("M26 74C29 84 31 92 33 101M26 74C27 84 29 93 32 102", 1) +
        line("M2 82C6 81 8 81 11 83", 1.1) +
        line("M1 100C4 104 8 108 10 114C12 126 11 138 10 148", 1.7) + line("M10 116C15 122 16 130 15 138", 0.9) +
        line("M10 148C12 160 11 174 9 190M10 148C8 160 7 174 8 188M10 153C10 164 10 172 10 180", 0.9),
    ) +
    text(6, 202, "R", 7) + text(104, 202, "L", 7),
);

const uterus = draw(
  "Uterus and ovaries",
  180,
  116,
  both(
    90,
    // Outer wall with the tube, then the cavity.
    line("M0 14C12 14 22 18 26 28C40 22 54 20 66 28C72 32 76 40 74 48M27 34C40 29 52 27 61 33C66 37 68 42 67 48M27 34C26 50 16 62 13 72C12 80 14 86 17 90C18 98 18 106 18 112", 1.4) +
      line("M74 48C78 50 80 54 78 57M67 48C64 50 62 54 64 57M71 48V58M74 48L75 58M69 48L68 58", 0.8) +
      line("M0 28C8 27 16 28 22 31C16 42 6 56 4 70C3 78 4 84 5 90", 0.9) +
      `<ellipse cx="50" cy="56" rx="13" ry="8.5" transform="rotate(-14 50 56)"/>` +
      '<circle cx="45" cy="56" r="2" stroke-width=".7"/><circle cx="52" cy="53" r="2.6" stroke-width=".7"/><circle cx="55" cy="58" r="1.6" stroke-width=".7"/>' +
      line("M37 58C31 58 26 56 22 53", 0.8) +
      line("M5 90C9 94 14 94 17 90", 1.2),
  ) +
    text(90, 23, "Fundus", 5) + text(120, 82, "Cervix", 5.5) + text(122, 106, "Vagina", 5.5) + text(38, 76, "Ovary", 5.5) + text(142, 76, "Ovary", 5.5) + text(36, 18, "Tube", 5.5) + text(144, 18, "Tube", 5.5) + text(8, 112, "R", 8) + text(172, 112, "L", 8),
);

const kub = draw(
  "Kidneys, ureters, bladder",
  130,
  150,
  both(
    65,
    `<path d="M44 14C58 16 60 48 46 56C36 60 30 52 33 44C35 38 35 34 32 28C28 18 34 12 44 14Z" stroke-width="1.5"/>` +
      line("M33 36C38 28 40 24 43 23M33 36C40 35 44 35 48 35M33 38C38 44 40 47 43 49", 1.8) +
      line("M34 33C28 33 25 38 24 44C20 62 24 84 18 102M34 40C30 40 28 44 27 48C24 64 28 86 21 104", 1) +
      line("M0 98C14 96 26 104 24 118C22 128 12 132 4 134V146", 1.5),
  ) +
    fine("M61 126L57 119M69 126L73 119M57 119H73") +
    text(65, 112, "Bladder", 5.5) + text(19, 70, "Kidney", 5.5) + text(111, 70, "Kidney", 5.5) + text(27, 92, "Ureter", 5.5) + text(103, 92, "Ureter", 5.5) + text(8, 146, "R", 8) + text(122, 146, "L", 8),
);

/** The same drawing for the right side (viewer's left, mirrored) and the left. */
const pair = (right: number, left: number, half: string) => `<g transform="translate(${right} 0) scale(-1 1)">${half}</g><g transform="translate(${left} 0)">${half}</g>`;
const ellipse = (x: number, y: number, rx: number, ry: number, more = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"${more && ` ${more}`}/>`;
/** Bones end to end along the points, with a joint gap between them, thinner towards the tip. */
const bones = (rays: readonly (readonly [number, number][])[], width: number) =>
  tubes(
    rays.flatMap((pts) =>
      pts.slice(1).map(([x2, y2], i): [string, number] => {
        const [x1, y1] = pts[i];
        const w = width - i * 0.7;
        const cut = (w / 2 + 0.5) / Math.hypot(x2 - x1, y2 - y1);
        const at = (t: number) => `${(x1 + (x2 - x1) * t).toFixed(1)} ${(y1 + (y2 - y1) * t).toFixed(1)}`;
        return [`M${at(cut)}L${at(1 - cut)}`, w];
      }),
    ),
    1.2,
  );

/** Neck, chest and low back vertebrae: name, how many, height, width from the back at the top and bottom, depth, forward (-) or backward curve. */
const SPINE = [
  ["C", 7, 4.4, 11, 13, 7, -4],
  ["T", 12, 5.8, 12, 16, 9, 7],
  ["L", 5, 8.4, 18, 21, 12, -5],
] as const;
function spineBody(): string {
  let y = 10;
  const out: string[] = [];
  for (const [name, n, h, w0, w1, depth, curve] of SPINE) {
    for (let i = 0; i < n; i++) {
      const w = w0 + ((w1 - w0) * i) / (n - 1);
      const x = 122 + curve * Math.sin((Math.PI * (i + 0.5)) / n);
      const mid = y + h / 2;
      out.push(
        `<rect x="${(45 - w / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="1.4" stroke-width=".9"/>`,
        fine(`M${(45 - w / 2).toFixed(1)} ${mid.toFixed(1)}h-5M${(45 + w / 2).toFixed(1)} ${mid.toFixed(1)}h5M45 ${(y + 1).toFixed(1)}v${h - 1}`),
        `<rect x="${(x - depth / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${depth}" height="${h}" rx="1.2" stroke-width=".9"/>`,
        fine(`M${(x + depth / 2).toFixed(1)} ${mid.toFixed(1)}l9 ${(h * 0.7).toFixed(1)}`),
      );
      if (i === 0 || i === n - 1) out.push(text(82, mid + 2, `${name}${i + 1}`, 6));
      y += h + 1.2;
    }
  }
  return out.join("");
}
const spine = draw(
  "Spine",
  160,
  232,
  spineBody() +
    `<g transform="translate(0 8)">${line("M34 175C38 173 52 173 56 175C56 186 50 196 45 200C40 196 34 186 34 175Z", 1) + fine("M40 180H50M41 185H49M42 190H48") + line("M45 201L43 208H47Z", 0.9) +
    line("M116 175L127 174C133 182 137 192 134 200C126 196 118 186 116 175Z", 1) + line("M133 202C133 206 130 209 127 210", 1)}</g>` +
    text(82, 198, "Sacrum", 5.5) + text(82, 216, "Coccyx", 5.5) + text(45, 228, "From behind", 6.5) + text(122, 228, "From the side", 6.5) + text(10, 14, "L", 7) + text(68, 14, "R", 7),
);

const shoulder = draw(
  "Shoulders",
  200,
  124,
  pair(
    50,
    150,
    line("M2 25C-1 31 -1 40 3 46C0 58 -8 76 -16 94C-22 98 -26 92 -27 84C-30 64 -32 46 -32 28C-24 24 -10 24 2 25Z") +
      `<path d="M6 28C10 18 26 18 30 28C34 38 28 46 26 54L24 112M6 28C2 34 6 44 13 48C15 54 14 60 14 112" stroke-width="1.5"/>` +
      '<path d="M-44 17C-30 8 -14 17 8 9L10 13C-12 22 -30 14 -43 22Z" fill="#fff"/><path d="M11 8C20 5 30 9 32 16C26 16 18 14 11 14Z" fill="#fff"/><path d="M-9 25C-7 19 1 19 5 25C2 28 -4 28 -9 25Z" fill="#fff"/>',
  ) +
    text(100, 11, "Clavicle", 5.5) + text(100, 62, "Scapula", 5.5) + text(54, 104, "Humerus", 5.5) + text(146, 104, "Humerus", 5.5) + text(14, 6, "Acromion", 5) + text(186, 6, "Acromion", 5) + text(8, 120, "R", 8) + text(192, 120, "L", 8),
);

const knee = draw(
  "Knees",
  190,
  138,
  pair(
    48,
    142,
    line("M-9 4C-8 24 -12 38 -21 46C-27 54 -24 66 -15 67C-8 68 -5 62 0 60C5 62 8 68 16 67C25 65 27 53 21 46C13 38 9 24 9 4M-22 75C-12 73 -4 74 0 71C4 74 12 73 22 75C24 83 15 90 11 100L9 130M-22 75C-24 85 -14 90 -11 100L-9 130", 1.4) +
      line("M18 88C24 82 31 87 28 94C25 98 24 102 23 130M18 88C16 92 20 95 19 99L17 130") +
      ellipse(-13, 70.6, 8, 1.7, 'fill="#ddd" stroke-width=".7"') + ellipse(13, 70.6, 8, 1.7, 'fill="#ddd" stroke-width=".7"') +
      line("M-26 56C-29 68 -26 82 -19 92M26 56C31 66 31 76 28 85", 0.8) +
      ellipse(0, 43, 10, 11, 'fill="#fff"'),
  ) +
    text(95, 26, "Femur", 5.5) + text(95, 46, "Patella", 5.5) + text(95, 73, "Meniscus", 5.5) + text(95, 112, "Tibia", 5.5) + text(12, 112, "Fibula", 5.5) + text(178, 112, "Fibula", 5.5) + text(95, 90, "Inner side", 5) + text(8, 134, "R", 8) + text(182, 134, "L", 8),
);

/** Seen from the back with the fingers up, so the thumb is on the outer side. */
const hands = draw(
  "Hands, from the back",
  170,
  140,
  pair(
    44,
    126,
    bones([[[8, 80], [14, 55], [17.5, 37], [19.5, 25], [21, 14]], [[2, 79], [4, 52], [5, 32], [5.5, 19], [6, 7]], [[-4, 80], [-7, 55], [-9, 36], [-10.5, 24], [-11.5, 13]], [[-10, 83], [-16, 61], [-20, 47], [-22.5, 38], [-24.5, 29]], [[15, 89], [25, 73], [32, 61], [37, 50]]], 5.6) +
      [[11, 87], [3.5, 86], [-3.5, 86.5], [-10, 89], [9, 95], [1.5, 95], [-5.5, 96]].map(([x, y]) => ellipse(x, y, 3.6, 3.6, 'stroke-width=".9"')).join("") +
      line("M14 134L13 108C14 102 11 101 7 101C2 101 0 103 1 107L4 134M-4 134L-3 110C-2 105 -5 103 -8 103C-12 103 -13 106 -12 110L-10 134"),
  ) +
    text(6, 136, "R", 8) + text(164, 136, "L", 8) + text(85, 122, "Radius outside,", 4.8) + text(85, 128, "ulna inside", 4.8) + text(10, 43, "Thumb", 5) + text(160, 43, "Thumb", 5),
);

/** Seen from above with the toes towards the viewer, so the big toe is on the inner side. */
const feet = draw(
  "Feet, from above",
  130,
  134,
  pair(
    36,
    94,
    bones([[[-9, 60], [-12, 88], [-13, 102], [-13, 113]]], 7) +
      bones([[[-2.5, 58], [-3, 90], [-3, 101], [-3, 108], [-3, 115]], [[3.5, 59], [4.5, 88], [5.5, 98], [6, 105], [6.5, 111]], [[9, 61], [11.5, 86], [13.5, 95], [14.5, 101], [15.5, 107]], [[14, 64], [19, 84], [21.5, 92], [23, 98], [24, 103]]], 5) +
      [[-9, 54], [-2.5, 53], [3.5, 54]].map(([x, y]) => ellipse(x, y, 3, 4.4, 'stroke-width=".9"')).join("") +
      line("M8 57C8 50 8 44 11 42C15 43 17 52 16 59C13 61 10 60 8 57Z", 0.9) + ellipse(-3, 44.5, 9, 3.6, 'stroke-width=".9"') +
      line("M-10 38C-13 28 -8 21 -1 21C6 21 8 28 5 34C3 39 -6 41 -10 38Z", 1) + line("M8 40C12 34 14 22 11 12C8 5 -2 5 -4 12C-5 15 -5 18 -4 21", 1),
  ) +
    text(65, 12, "Heel", 5.5) + text(65, 32, "Talus", 5.5) + text(65, 122, "Big toes", 5.5) + text(6, 130, "R", 8) + text(124, 130, "L", 8),
);

/** The baby head down, its middle at 0, 0. */
const BABY =
  '<circle cx="-2" cy="27" r="13"/>' +
  line("M8 18C20 8 22 -16 10 -28C2 -36 -12 -34 -15 -24C-16 -19 -15 -14 -12 -11", 1.3) +
  line("M-15 -24C-24 -18 -26 -8 -18 -4C-14 -2 -10 -5 -8 -8M-18 -4C-20 0 -14 3 -10 1", 1.1) +
  line("M-6 14C-14 12 -20 8 -18 3M-2 13C-6 8 -8 6 -10 4", 1.1) +
  fine("M-7 27C-6 26 -5 26 -4 27M-14 29L-16 31L-13 32");
const pregnancy = (title: string, turn: number, up = 0, size = 1) =>
  draw(
    title,
    150,
    160,
    both(75, line("M34 2C38 24 47 44 48 70C49 94 44 112 46 130C47 142 48 150 49 158", 1.4)) +
      `<path d="M75 22C102 22 114 50 111 80C109 106 94 128 82 142C79 146 71 146 68 142C56 128 41 106 39 80C36 50 48 22 75 22Z" stroke-width="1.6"/>` +
      `<g transform="translate(75 ${78 - up}) rotate(${turn}) scale(${size})">${BABY}</g>` +
      dashed("M18 24H44M106 24H132M18 82H37M113 82H132M18 136H62M88 136H132") +
      text(133, 26, "36 wk", 5.5, "start") + text(133, 84, "22 wk", 5.5, "start") + text(133, 138, "12 wk", 5.5, "start") + text(8, 156, "R", 8) + text(142, 156, "L", 8),
  );
const headDown = pregnancy("Pregnancy, head down", 0, -8);
const breech = pregnancy("Pregnancy, breech", 180, -4);
const transverse = pregnancy("Pregnancy, transverse", 90, 6, 0.82);

const cervix = draw(
  "Cervix",
  120,
  120,
  `<circle cx="60" cy="60" r="42" stroke-width="1.6"/><circle cx="60" cy="60" r="20" stroke-width=".7" stroke-dasharray="2.5 2"/><path d="M50 60C54 55 66 55 70 60C66 65 54 65 50 60Z" fill="#ddd"/>` +
    fine("M60 18V26M60 94V102M18 60H26M94 60H102") +
    text(60, 13, "12", 7) + text(110, 62.5, "3", 7) + text(60, 113, "6", 7) + text(10, 62.5, "9", 7) + text(60, 74, "Os", 5),
);

/** The nose is towards +x. */
const EYE_FRONT =
  `<path d="M-42 42C-28 16 16 12 42 46C22 66 -22 68 -42 42Z" stroke-width="1.5"/><circle cx="-2" cy="40" r="19.5"/><circle cx="-2" cy="40" r="7" fill="#ddd"/>` +
  line("M34 42C37 42 39 44 38 48", 0.8) + fine("M-40 28C-22 6 18 4 42 30M-36 31L-42 26M-27 23L-32 16M-14 18L-17 10M0 17L0 9M14 20L17 12M26 28L31 21M-24 60L-27 65M-8 63L-9 69M8 62L10 68") +
  fine([0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = (a * Math.PI) / 180; return `M${(-2 + 10 * Math.cos(r)).toFixed(1)} ${(40 + 10 * Math.sin(r)).toFixed(1)}L${(-2 + 16 * Math.cos(r)).toFixed(1)} ${(40 + 16 * Math.sin(r)).toFixed(1)}`; }).join(""));
const eyeFront = draw(
  "Front of the eye",
  210,
  160,
  `<g transform="translate(52 0)">${EYE_FRONT}</g><g transform="translate(158 0) scale(-1 1)">${EYE_FRONT}</g>` +
    pair(
      52,
      158,
      line("M-14 90C-32 100 -32 134 -14 144M-14 90C4 82 22 82 32 88M-14 144C4 152 22 152 32 146", 1.5) + line("M-12 94C-26 103 -26 131 -12 140", 0.9) +
        line("M-10 96L-7 110M-10 138L-7 124", 2.4) + ellipse(2, 117, 7, 17, 'fill="#eee"') + fine("M-10 95L0 101M-10 139L0 133"),
    ) +
    text(105, 98, "Cornea", 5.5) + text(105, 108, "Anterior chamber", 5.5) + text(105, 118, "Iris", 5.5) + text(105, 128, "Lens", 5.5) + text(52, 80, "Right eye (OD)", 6.5) + text(158, 80, "Left eye (OS)", 6.5) + text(105, 157, "Side section", 5.5),
);

const brain = draw(
  "Brain",
  220,
  126,
  line("M14 66C8 46 20 24 44 16C66 8 96 14 110 34C120 48 120 66 110 74C104 78 98 78 92 78C84 88 62 92 44 86C34 84 30 78 32 72C24 74 16 72 14 66Z", 1.6) +
    line("M32 72C44 66 60 58 80 56") + line("M66 13C62 26 66 40 62 58", 1) + dashed("M100 24C98 40 96 58 92 78") +
    line("M88 80C96 76 110 76 112 84C112 94 100 100 90 96C84 94 84 86 88 80Z") + fine("M89 86H110M89 91H107") + line("M68 88C72 96 74 104 72 116M84 90C82 98 82 108 82 116", 1.2) +
    text(40, 44, "Frontal", 6) + text(81, 38, "Parietal", 6) + text(58, 78, "Temporal", 6) + text(106, 56, "Occip.", 5) + text(122, 100, "Cerebellum", 5) + text(60, 112, "Brainstem", 5, "end") + text(60, 124, "Left side", 6) +
    `<path d="M174 12C196 12 210 34 210 62C210 90 196 108 174 108C152 108 138 90 138 62C138 34 152 12 174 12Z" stroke-width="1.6"/>` +
    both(174, line("M3 38C10 34 12 42 8 50C6 56 5 58 4 60M4 74C10 78 14 86 12 92", 1.2) + ellipse(9, 66, 5, 7.5, 'stroke-width=".8"') + line("M18 48C24 54 24 68 17 76C14 66 14 56 18 48Z", 0.8) + fine("M35 54C29 56 27 60 28 64M22 22C20 26 20 28 22 32M32 84C28 84 26 86 26 90")) +
    fine("M174 13V36M174 84V107") + text(141, 16, "R", 7) + text(207, 16, "L", 7) + text(174, 7, "Front", 5) + text(174, 121, "Section from below", 6),
);

/** Main sensory levels only, on the body outline. Lines and names sit on the usual landmarks. */
const dermatomes = draw(
  "Dermatomes",
  232,
  214,
  `<g transform="translate(58 0)">${HEAD}</g><g transform="translate(172 0)">${HEAD}</g>` +
    both(58, line(HALF_BODY)) + both(172, line(HALF_BODY)) +
    both(58, dashed("M0 37H17M0 56H17M0 88H15M0 104L19 100") + fine("M26 58L36 54M33 88L42 84M37 112L44 114M31 110L26 124M14 168L24 166M14 192L24 188")) +
    both(172, dashed("M0 37H17M0 56H17M0 88H15") + fine("M26 58L36 54M33 88L42 84M37 112L44 114M31 110L26 124M14 168L24 166")) +
    [58, 172].map((x) => ([[-41, 55, "C5"], [41, 55, "C5"], [-47, 85, "C6"], [47, 85, "C6"], [-49, 117, "C7"], [49, 117, "C7"], [-26, 130, "C8"], [26, 130, "C8"], [0, 53, "T4"], [0, 85, "T10"]] as const).map(([dx, y, t]) => text(x + dx, y, t, 5)).join("")).join("") +
    text(58, 34, "C4", 5) + [-1, 1].map((d) => text(58 + d * 10, 124, "L2", 5) + text(58 + d * 10, 143, "L3", 5) + text(58 + d * 9, 166, "L4", 5) + text(58 + d * 29, 168, "L5", 5) + text(58 + d * 29, 190, "S1", 5) + text(172 + d * 8, 114, "S3", 5) + text(172 + d * 11, 134, "S2", 5) + text(172 + d * 10, 166, "S1", 5) + text(172 + d * 29, 168, "L5", 5)).join("") + text(58, 101, "L1", 5) +
    text(172, 34, "C7", 5) + text(58, 210, "Front", 7) + text(172, 210, "Back", 7) + text(10, 14, "R", 7) + text(104, 14, "L", 7) + text(126, 14, "L", 7) + text(222, 14, "R", 7),
);

const soles = draw(
  "Soles of the feet",
  110,
  124,
  pair(
    30,
    80,
    line("M-13 46C-16 62 -8 76 -9 94C-9 112 12 112 12 95C12 78 19 64 18 48C16 34 -9 30 -13 46Z", 1.5) +
      ellipse(-8, 24, 6, 8.5) + ellipse(1.5, 24, 3.4, 5.2) + ellipse(8, 27, 3.2, 4.8) + ellipse(13.5, 31.5, 3, 4.3) + ellipse(18, 38, 2.6, 3.7) +
      [[-8, 23], [-6, 47], [4, 46], [13, 51], [10, 72], [1, 98]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" stroke-width=".5" stroke-dasharray="1 1"/>`).join(""),
  ) + text(55, 121, "Circles: places to test feeling", 5) + text(6, 118, "R", 8) + text(104, 118, "L", 8),
);

/** Facing the viewer's left: the patient's left side. */
const PROFILE =
  line("M-14 22C-20 29 -21 37 -19 44C-22 52 -28 57 -27 60C-25 62 -21 61 -20 63C-20 65 -23 66 -23 69C-21 70 -20 71 -22 73C-22 75 -19 76 -20 79C-20 87 -12 89 -4 85C5 81 10 73 11 64M-14 22C-6 8 24 6 30 28C34 44 28 56 23 62C21 72 23 86 26 100M-6 86C-3 92 -4 96 -6 102", 1.4) +
  line("M6 44C8 39 15 40 14 47C14 53 10 54 9 58C6 59 5 54 6 50", 0.9) + line("M-17 45C-14 43 -11 43 -9 45C-11 48 -15 48 -17 46M-19 38C-15 36 -11 36 -8 38", 0.9) + fine("M-22 73L-15 72");
const face = draw(
  "Face",
  210,
  116,
  `<g transform="translate(36 0) scale(-1 1)">${PROFILE}</g><g transform="translate(174 0)">${PROFILE}</g>` +
    both(105, line("M0 10C18 10 26 24 25 44C24 64 14 84 0 90M25 44C30 41 31 48 28 56C27 60 25 60 24 59M11 86C11 94 14 98 20 102", 1.4) + line("M5 44C9 40 15 40 18 44C15 47 9 47 5 44ZM4 37C9 33 15 33 20 36", 0.9) + '<circle cx="11.5" cy="43.7" r="1.9" fill="#222"/>' + line("M3 46C3 54 6 58 6 61C5 63 2 62 0 63M0 72C4 70 7 72 10 74C7 78 4 79 0 79", 0.9) + fine("M0 74H10")) +
    text(36, 113, "Right side", 6.5) + text(105, 113, "Front", 6.5) + text(174, 113, "Left side", 6.5) + text(66, 16, "R", 7) + text(144, 16, "L", 7),
);

export const DRAWINGS = { coronary, aorta, chest, trunk, digestive, fundus, analCanal, rectum, colon, arteries, body, uterus, kub, spine, shoulder, knee, hands, feet, headDown, breech, transverse, cervix, eyeFront, brain, dermatomes, soles, face } as const;
