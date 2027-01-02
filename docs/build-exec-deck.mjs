// Updates ASL-QA-Command-Center-Exec-Deck.pptx:
//   * slide 1: lays out ASL logo top-left and DnT logo top-right on a white card, "Delivered by" label
//   * appends four coloured wireframe flow-diagram slides:
//       - Requirement lifecycle (Upload → Analyze → Plan → Cases → Automate → Review → PR → Release)
//       - Six gated approvals (Gate 1 cases → Gate 2 plan → Gate 3 code → Gate 4 fixes → Gate 5 PR → Gate 6 merge)
//       - Agent pipeline (Planner → Case Writer → Generator → Healer + MCP / hooks feed lines)
//       - P2P role handoff (Requester → Budget Holder → Procurement → Supplier)
// Input  : docs/ASL-QA-Command-Center-Exec-Deck.pptx (original), docs/assets/{asl-logo,dnt-logo}.png
// Output : docs/ASL-QA-Command-Center-Exec-Deck-updated.pptx (never overwrites the original;
//          the user can rename once PowerPoint releases its lock file).
//
// A .pptx is a zip of XML + media. We do surgical edits to preserve the rest of the deck's look.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const JSZip = require('jszip');

const REPO = path.resolve(import.meta.dirname, '..');
// Always build from the untouched baseline so the script stays idempotent.
// (The baseline was saved the first time the script overwrote the original.)
const SRC_CANDIDATES = [
  path.join(REPO, 'docs', 'ASL-QA-Command-Center-Exec-Deck-backup-pre-v2.pptx'),
  path.join(REPO, 'docs', 'ASL-QA-Command-Center-Exec-Deck.pptx'),
];
const SRC = SRC_CANDIDATES.find((p) => fs.existsSync(p));
const OUT = path.join(REPO, 'docs', 'ASL-QA-Command-Center-Exec-Deck-updated.pptx');
const _ASL_LOGO = path.join(REPO, 'docs', 'assets', 'asl-logo.png');
const DNT_LOGO = path.join(REPO, 'docs', 'assets', 'dnt-logo.png');
// Work in memory with JSZip — no extraction to disk needed.
let zip;

// --- helpers --------------------------------------------------------------------------------------------------------
const writeEntry = (name, content) => {
  const data = typeof content === 'string' ? content : content;
  zip.file(name, data);
};
const readEntry = async (name) => {
  const f = zip.file(name);
  if (!f) throw new Error(`entry not found: ${name}`);
  return await f.async('string');
};

// EMU per inch = 914400; slide is 16:9, 13.33"x7.5" -> 12191695 x 6858000 EMU
const EMU = (inches) => Math.round(inches * 914400);

// --- colours --------------------------------------------------------------------------------------------------------
const NAVY = '0A2140'; // background
const BLUE_LINE = '0A4C9E'; // accent line
const GREEN_LINE = '13B981'; // thin accent
const CARD_BG = '0F1B2D'; // card interior
const _CARD_BORDER = '0A4C9E';
const _CARD_ACCENT = '13B981';
const TEXT_WHITE = 'FFFFFF';
const TEXT_BLUE_SOFT = 'DCE8F6';
const TEXT_GREY = '7B8AA5';
const _WHITE_CARD = 'FBFCFD';
const PALETTE = ['1E88E5', '00ACC1', '7CB342', 'FB8C00', 'E53935', '8E24AA', '3949AB', '6D4C41'];

// --- XML builders ---------------------------------------------------------------------------------------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const backgroundRect = () =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="bg"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
  `<a:xfrm><a:off x="0" y="0"/><a:ext cx="12191695" cy="6858000"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  `<a:solidFill><a:srgbClr val="${NAVY}"/></a:solidFill>` +
  `<a:ln w="12700"><a:solidFill><a:srgbClr val="${NAVY}"/></a:solidFill></a:ln></p:spPr></p:sp>`;

const footerLines = () =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="accent1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
  `<a:xfrm><a:off x="0" y="5669280"/><a:ext cx="12191695" cy="73152"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  `<a:solidFill><a:srgbClr val="${BLUE_LINE}"/></a:solidFill>` +
  `<a:ln w="12700"><a:solidFill><a:srgbClr val="${BLUE_LINE}"/></a:solidFill></a:ln></p:spPr></p:sp>` +
  `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="accent2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
  `<a:xfrm><a:off x="0" y="5742432"/><a:ext cx="12191695" cy="36576"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  `<a:solidFill><a:srgbClr val="${GREEN_LINE}"/></a:solidFill>` +
  `<a:ln w="12700"><a:solidFill><a:srgbClr val="${GREEN_LINE}"/></a:solidFill></a:ln></p:spPr></p:sp>`;

const footerText = (left, right) =>
  textBox({
    x: 457200,
    y: 5943600,
    w: 11277295,
    h: 320040,
    align: 'ctr',
    size: 1200,
    italic: true,
    color: TEXT_GREY,
    text: `${left}    ·    ${right}`,
  });

const textBox = ({
  x,
  y,
  w,
  h,
  text,
  size = 1400,
  color = TEXT_WHITE,
  bold = false,
  italic = false,
  align = 'ctr',
  anchor = 'ctr',
  font = 'Calibri',
}) => {
  const id = nextId();
  const runs = Array.isArray(text) ? text : [{ t: text, size, color, bold, italic }];
  const paragraphs = runs
    .map(
      (r) =>
        `<a:p><a:pPr algn="${r.align ?? align}" indent="0" marL="0"><a:buNone/></a:pPr>` +
        `<a:r><a:rPr lang="en-US" sz="${r.size ?? size}"${(r.bold ?? bold) ? ' b="1"' : ''}${(r.italic ?? italic) ? ' i="1"' : ''} dirty="0">` +
        `<a:solidFill><a:srgbClr val="${r.color ?? color}"/></a:solidFill>` +
        `<a:latin typeface="${font}" pitchFamily="34" charset="0"/>` +
        `<a:ea typeface="${font}" pitchFamily="34" charset="-122"/>` +
        `<a:cs typeface="${font}" pitchFamily="34" charset="-120"/>` +
        `</a:rPr><a:t>${esc(r.t)}</a:t></a:r></a:p>`,
    )
    .join('');
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="txt${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" rtlCol="0" anchor="${anchor}"/>` +
    `<a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
  );
};

const picture = (rId, x, y, w, h, alt = '') => {
  const id = nextId();
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="pic${id}" descr="${esc(alt)}"/>` +
    `<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${rId}"/><a:srcRect l="0" r="0" t="0" b="0"/><a:stretch/></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
};

const roundRect = (x, y, w, h, fill, border = null, adj = '9091') => {
  const id = nextId();
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="rr${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` +
    (border
      ? `<a:ln w="19050"><a:solidFill><a:srgbClr val="${String(border)}"/></a:solidFill><a:prstDash val="solid"/></a:ln>`
      : `<a:ln/>`) +
    `</p:spPr></p:sp>`
  );
};

const _rect = (x, y, w, h, fill, border = null) => {
  const id = nextId();
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="r${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` +
    (border ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${String(border)}"/></a:solidFill></a:ln>` : `<a:ln/>`) +
    `</p:spPr></p:sp>`
  );
};

// A right-pointing arrow connector between two horizontal blocks. Drawn as an <a:prstGeom prst="rightArrow"/> shape.
const arrow = (x, y, w, h, fill) => {
  const id = nextId();
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="ar${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>` +
    `<a:prstGeom prst="rightArrow"><a:avLst><a:gd name="adj1" fmla="val 50000"/><a:gd name="adj2" fmla="val 50000"/></a:avLst></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill><a:ln/></p:spPr></p:sp>`
  );
};

const slideTitle = (eyebrow, title) =>
  textBox({
    x: 457200,
    y: 300000,
    w: 11277295,
    h: 350000,
    align: 'l',
    size: 1200,
    bold: true,
    color: GREEN_LINE,
    text: eyebrow.toUpperCase(),
  }) +
  textBox({
    x: 457200,
    y: 620000,
    w: 11277295,
    h: 700000,
    align: 'l',
    size: 3200,
    bold: true,
    color: TEXT_WHITE,
    text: title,
  });

// --- flow block (one stage in a flow diagram) ------------------------------------------------------------------------
const flowBlock = (x, y, w, h, color, { num, title, body }) => {
  const parts = [];
  parts.push(roundRect(x, y, w, h, CARD_BG, color, '12500'));
  // Number badge (round pill in upper-left of the block)
  const badgeW = EMU(0.45),
    badgeH = EMU(0.45);
  parts.push(roundRect(x + EMU(0.18), y + EMU(0.18), badgeW, badgeH, color, null, '50000'));
  parts.push(
    textBox({
      x: x + EMU(0.18),
      y: y + EMU(0.18),
      w: badgeW,
      h: badgeH,
      text: String(num),
      size: 1400,
      bold: true,
      color: TEXT_WHITE,
      align: 'ctr',
      anchor: 'ctr',
    }),
  );
  // Title
  parts.push(
    textBox({
      x: x + EMU(0.14),
      y: y + EMU(0.7),
      w: w - EMU(0.28),
      h: EMU(0.5),
      text: title,
      size: 1500,
      bold: true,
      color: TEXT_WHITE,
      align: 'ctr',
      anchor: 'ctr',
    }),
  );
  // Body (if any)
  if (body) {
    parts.push(
      textBox({
        x: x + EMU(0.18),
        y: y + EMU(1.18),
        w: w - EMU(0.36),
        h: h - EMU(1.3),
        text: body,
        size: 1000,
        color: TEXT_BLUE_SOFT,
        align: 'ctr',
        anchor: 't',
      }),
    );
  }
  return parts.join('');
};

// --- id generator (reset per slide) ----------------------------------------------------------------------------------
let _nextId = 100;
function nextId() {
  return _nextId++;
}
function resetIds() {
  _nextId = 100;
}

// --- slide shells ---------------------------------------------------------------------------------------------------
const slideHead = (bgHex) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld name="Slide"><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
const SLIDE_HEAD = slideHead(NAVY);
const SLIDE_TAIL = `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

const relsWithImages = (layoutRel, imageRels /* [{id, target}] */, extras = [] /* [{id,type,target}] */) => {
  const images = imageRels
    .map(
      (r) =>
        `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${r.target}"/>`,
    )
    .join('');
  const other = extras.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${images}${layoutRel}${other}</Relationships>`;
};

// --- slide 1: clean WHITE background, ASL top-left + DnT top-right -------------------------------------------------
function buildSlide1() {
  resetIds();
  const SLIDE_W = 12191695,
    SLIDE_H = 6858000;
  const MARGIN = EMU(0.6);
  const TITLE_NAVY = '0A2140';
  const SUBTITLE_SLATE = '4A5877';
  const HAIRLINE_BLUE = '0A4C9E';
  const HAIRLINE_GREEN = '13B981';
  const PILL_FILL = 'F4F7FB';
  const PILL_BORDER = 'CFDCEE';
  const PILL_BIG = '0A4C9E';
  const PILL_SMALL = '4A5877';

  const parts = [];
  // White background
  const bgId = nextId();
  parts.push(
    `<p:sp><p:nvSpPr><p:cNvPr id="${bgId}" name="bg"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${SLIDE_W}" cy="${SLIDE_H}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>` +
      `<a:ln w="12700"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></p:spPr></p:sp>`,
  );

  // Subtle top separator line (keeps the visual anchor under the logos)
  const lineY = EMU(1.85);
  const lineId = nextId();
  parts.push(
    `<p:sp><p:nvSpPr><p:cNvPr id="${lineId}" name="topLine"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="${MARGIN}" y="${lineY}"/><a:ext cx="${SLIDE_W - 2 * MARGIN}" cy="${EMU(0.02)}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="E4ECF6"/></a:solidFill>` +
      `<a:ln/></p:spPr></p:sp>`,
  );

  // Logos: ASL top-LEFT corner, DnT top-RIGHT corner, same vertical centre
  const logoRowY = EMU(0.55);
  const aslW = EMU(1.4),
    aslH = EMU(1.0); // scaled to fit
  const dntW = EMU(1.5),
    dntH = EMU(0.9);
  parts.push(picture('rId1', MARGIN, logoRowY, aslW, aslH, 'ASL Aviation Holdings logo'));
  parts.push(picture('rId2', SLIDE_W - MARGIN - dntW, logoRowY + EMU(0.05), dntW, dntH, 'DnT Infotech logo'));
  // Small "Delivered by" caption above DnT
  parts.push(
    textBox({
      x: SLIDE_W - MARGIN - dntW,
      y: EMU(0.18),
      w: dntW,
      h: EMU(0.28),
      text: 'Delivered by',
      size: 1000,
      italic: true,
      color: SUBTITLE_SLATE,
      align: 'r',
      anchor: 'ctr',
    }),
  );

  // Title + subtitle centred, dark text on white
  parts.push(
    textBox({
      x: MARGIN,
      y: EMU(2.4),
      w: SLIDE_W - 2 * MARGIN,
      h: EMU(1.0),
      text: 'ASL QA Command Center',
      size: 4400,
      bold: true,
      color: TITLE_NAVY,
    }),
  );
  parts.push(
    textBox({
      x: MARGIN,
      y: EMU(3.5),
      w: SLIDE_W - 2 * MARGIN,
      h: EMU(0.6),
      text: 'AI-Powered Test Automation Framework for Procure-to-Pay',
      size: 2000,
      color: SUBTITLE_SLATE,
    }),
  );

  // Four feature pills — light pills with navy text
  const pillY = EMU(4.85),
    pillW = EMU(2.35),
    pillH = EMU(1.1),
    gap = EMU(0.26);
  const pillStartX = Math.floor((SLIDE_W - (pillW * 4 + gap * 3)) / 2);
  const pills = [
    { big: '14-stage', small: 'gated lifecycle' },
    { big: 'Playwright', small: 'POM framework' },
    { big: 'Claude AI', small: 'test generation' },
    { big: 'End-to-end', small: 'traceability' },
  ];
  pills.forEach((p, i) => {
    const x = pillStartX + i * (pillW + gap);
    parts.push(roundRect(x, pillY, pillW, pillH, PILL_FILL, PILL_BORDER, '12500'));
    parts.push(
      textBox({ x, y: pillY + EMU(0.12), w: pillW, h: EMU(0.5), text: p.big, size: 1800, bold: true, color: PILL_BIG }),
    );
    parts.push(
      textBox({ x, y: pillY + EMU(0.65), w: pillW, h: EMU(0.4), text: p.small, size: 1100, color: PILL_SMALL }),
    );
  });

  // Thin accent lines near the bottom (brand stripes)
  parts.push(
    `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="btmLine1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="0" y="${EMU(6.2)}"/><a:ext cx="${SLIDE_W}" cy="${EMU(0.08)}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="${HAIRLINE_BLUE}"/></a:solidFill>` +
      `<a:ln/></p:spPr></p:sp>`,
  );
  parts.push(
    `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="btmLine2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="0" y="${EMU(6.28)}"/><a:ext cx="${SLIDE_W}" cy="${EMU(0.04)}"/></a:xfrm>` +
      `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="${HAIRLINE_GREEN}"/></a:solidFill>` +
      `<a:ln/></p:spPr></p:sp>`,
  );
  parts.push(
    textBox({
      x: MARGIN,
      y: EMU(6.5),
      w: SLIDE_W - 2 * MARGIN,
      h: EMU(0.35),
      text: 'Executive Briefing for the Office of the CEO',
      size: 1400,
      italic: true,
      color: SUBTITLE_SLATE,
    }),
  );
  return slideHead('FFFFFF') + parts.join('') + SLIDE_TAIL;
}

// --- generic flow-diagram slide generator ---------------------------------------------------------------------------
function buildFlowSlide({ eyebrow, title, blocks, body, paletteStart = 0, rows = 1 }) {
  resetIds();
  const parts = [];
  parts.push(backgroundRect());
  parts.push(slideTitle(eyebrow, title));
  parts.push(footerLines());
  parts.push(footerText('ASL Aviation Holdings · Procure-to-Pay · QA Command Center', body));

  // Layout
  const usableLeft = EMU(0.6);
  const usableRight = 12191695 - EMU(0.6);
  const blockW = Math.floor(
    (usableRight - usableLeft - (blocks.length > 1 ? EMU(0.35) * (Math.ceil(blocks.length / rows) - 1) : 0)) /
      Math.ceil(blocks.length / rows),
  );
  const perRow = Math.ceil(blocks.length / rows);
  const blockH = rows === 1 ? EMU(2.4) : EMU(1.85);
  const rowGap = EMU(0.5);
  const topY = EMU(2.05);
  const arrowH = EMU(0.4);

  blocks.forEach((b, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const x = usableLeft + col * (blockW + EMU(0.35));
    const y = topY + row * (blockH + rowGap);
    const color = PALETTE[(paletteStart + i) % PALETTE.length];
    parts.push(flowBlock(x, y, blockW, blockH, color, { num: b.num ?? i + 1, title: b.title, body: b.body }));
    if (col < perRow - 1 && i + 1 < blocks.length) {
      const ax = x + blockW + EMU(0.035);
      const ay = y + (blockH - arrowH) / 2;
      parts.push(arrow(ax, ay, EMU(0.28), arrowH, color));
    }
  });

  return SLIDE_HEAD + parts.join('') + SLIDE_TAIL;
}

// --- slide contents --------------------------------------------------------------------------------------------------
const slide15 = buildFlowSlide({
  eyebrow: 'Requirement Lifecycle',
  title: 'From a requirement doc to a released build',
  body: 'Each stage is gated by a person — nothing auto-promotes',
  paletteStart: 0,
  rows: 2,
  blocks: [
    { title: 'Upload', body: 'Requirement DOCX / PDF / Jira link' },
    { title: 'Analyze', body: 'Clarify & approve the snapshot' },
    { title: 'Plan', body: 'Planner writes test plan v1' },
    { title: 'Cases', body: 'Writer drafts cases · Test Lead approves' },
    { title: 'Automate', body: 'Generator writes specs & POM' },
    { title: 'Review', body: 'Code changes reviewed in dashboard' },
    { title: 'PR', body: 'gh pr create → CI runs' },
    { title: 'Release', body: 'Manual validation + release sign-off' },
  ],
});

const slide16 = buildFlowSlide({
  eyebrow: 'Governance — Six Approval Gates',
  title: 'Every output is gated by a person; nothing is auto-promoted',
  body: 'Each gate records who decided, when, on exactly what content',
  paletteStart: 2,
  rows: 1,
  blocks: [
    { num: 'G1', title: 'Cases', body: 'Test Lead approves Draft → Approved' },
    { num: 'G2', title: 'Plan', body: 'Automation plan approved before build' },
    { num: 'G3', title: 'Code', body: 'Each spec / page-object reviewed' },
    { num: 'G4', title: 'Fixes', body: 'Healer proposals approved before apply' },
    { num: 'G5', title: 'PR', body: 'Test Lead opens gh pr' },
    { num: 'G6', title: 'Merge', body: 'After CI + manual validation passes' },
  ],
});

const slide17 = buildFlowSlide({
  eyebrow: 'Claude AI Agent Pipeline',
  title: 'Four agents, each gated; MCP & hooks feed them real app signal',
  body: 'Playwright MCP lets agents explore the live app · hooks record every event',
  paletteStart: 4,
  rows: 1,
  blocks: [
    { title: 'Planner', body: '/plan-requirement\nWrites test-plans/<REQ>.md' },
    { title: 'Case Writer', body: '/write-cases\nDrafts plain-English cases' },
    { title: 'Generator', body: '/automate-requirement\nWrites specs + page objects' },
    { title: 'Healer', body: '/heal-tests\nProposes locator / test fixes' },
  ],
});

const slide18 = buildFlowSlide({
  eyebrow: 'Procure-to-Pay Role Handoff',
  title: 'What the tests cover: the full P2P flow across four roles',
  body: 'Shared demo data · every record changes what everyone sees',
  paletteStart: 0,
  rows: 1,
  blocks: [
    { title: 'Requester', body: 'Raise the requisition · workspace view' },
    { title: 'Budget Holder', body: 'Approve with classification · tiered value' },
    { title: 'Procurement', body: 'Sourcing, supplier award, PO issue' },
    { title: 'Supplier', body: 'Acknowledge / request changes · invoice' },
  ],
});

// --- run -------------------------------------------------------------------------------------------------------------
async function main() {
  zip = await JSZip.loadAsync(fs.readFileSync(SRC));

  // Slide 1 + rels
  writeEntry('ppt/media/image-1-2.png', fs.readFileSync(DNT_LOGO));
  writeEntry('ppt/slides/slide1.xml', buildSlide1());
  writeEntry(
    'ppt/slides/_rels/slide1.xml.rels',
    relsWithImages(
      `<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
        `<Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>`,
      [
        { id: 'rId1', target: '../media/image-1-1.png' },
        { id: 'rId2', target: '../media/image-1-2.png' },
      ],
      [],
    ),
  );

  // New slides 15..18
  const NEW_SLIDES = [
    { file: 'slide15.xml', xml: slide15 },
    { file: 'slide16.xml', xml: slide16 },
    { file: 'slide17.xml', xml: slide17 },
    { file: 'slide18.xml', xml: slide18 },
  ];
  for (const s of NEW_SLIDES) {
    writeEntry(`ppt/slides/${s.file}`, s.xml);
    writeEntry(
      `ppt/slides/_rels/${s.file}.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
        `</Relationships>`,
    );
  }

  // [Content_Types].xml
  {
    let s = await readEntry('[Content_Types].xml');
    for (const sl of NEW_SLIDES) {
      if (!s.includes(`/ppt/slides/${sl.file}`)) {
        s = s.replace(
          '</Types>',
          `<Override PartName="/ppt/slides/${sl.file}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
        );
      }
    }
    writeEntry('[Content_Types].xml', s);
  }

  // presentation.xml.rels + presentation.xml
  {
    let s = await readEntry('ppt/_rels/presentation.xml.rels');
    const existing = [...s.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
    let next = Math.max(...existing) + 1;
    const newRelIds = [];
    for (const sl of NEW_SLIDES) {
      const id = `rId${next++}`;
      newRelIds.push({ id, file: sl.file });
      s = s.replace(
        '</Relationships>',
        `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/${sl.file}"/></Relationships>`,
      );
    }
    writeEntry('ppt/_rels/presentation.xml.rels', s);

    let pres = await readEntry('ppt/presentation.xml');
    const maxSldId = Math.max(...[...pres.matchAll(/<p:sldId id="(\d+)"/g)].map((m) => Number(m[1])), 256);
    let nextSldId = maxSldId + 1;
    const newIds = newRelIds
      .map((r) => {
        const x = `<p:sldId id="${nextSldId}" r:id="${r.id}"/>`;
        nextSldId += 1;
        return x;
      })
      .join('');
    pres = pres.replace('</p:sldIdLst>', newIds + '</p:sldIdLst>');
    writeEntry('ppt/presentation.xml', pres);
  }

  // Write the output pptx
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  if (fs.existsSync(OUT)) fs.unlinkSync(OUT);
  fs.writeFileSync(OUT, buf);
  console.log('Wrote:', OUT, 'size=', fs.statSync(OUT).size, 'bytes');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
