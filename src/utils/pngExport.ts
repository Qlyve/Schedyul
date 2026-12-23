import { DAYS_OF_WEEK } from '../types/index.ts';
import type { DayOfWeek, EnrollableBundle, GeneratedSchedule, MeetingSlot } from '../types/index.ts';
import { DAY_LABELS, formatDurationMinutes, formatMinutes12h } from '../components/timeUtils.ts';

interface CanvasPaletteEntry {
  fill: string;
  stroke: string;
  title: string;
  sub: string;
}

const CANVAS_COLORS: readonly CanvasPaletteEntry[] = [
  { fill: '#262e59', stroke: '#818cf8', title: '#e0e7ff', sub: '#c7d2fe' },
  { fill: '#113a33', stroke: '#34d399', title: '#d1fae5', sub: '#a7f3d0' },
  { fill: '#452c14', stroke: '#fbbf24', title: '#fef3c7', sub: '#fde68a' },
  { fill: '#13374d', stroke: '#38bdf8', title: '#e0f2fe', sub: '#bae6fd' },
  { fill: '#441a4a', stroke: '#e879f9', title: '#fae8ff', sub: '#f5d0fe' },
  { fill: '#133c3b', stroke: '#2dd4bf', title: '#ccfbf1', sub: '#99f6e4' },
  { fill: '#4a1829', stroke: '#fb7185', title: '#ffe4e6', sub: '#fecdd3' },
  { fill: '#2e1d52', stroke: '#a78bfa', title: '#ede9fe', sub: '#ddd6fe' },
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

/**
 * Renders a crisp high-DPI PNG timetable snapshot using native HTML5 Canvas (zero external deps).
 */
export function renderScheduleToPngDataUrl(
  schedule: GeneratedSchedule,
  planLabel = 'Timetable',
): string {
  const dpr = 2;
  const width = 1280;
  const headerHeight = 84;
  const dayHeaderHeight = 38;
  const timeAxisWidth = 84;
  const padX = 24;
  const padBottom = 24;

  let minStart = 420; // 7:00 AM
  let maxEnd = 1200; // 8:00 PM

  const tbaBundles: EnrollableBundle[] = [];
  const blocks: Array<{
    bundle: EnrollableBundle;
    slot: MeetingSlot;
    day: DayOfWeek;
    colorIdx: number;
  }> = [];

  schedule.bundles.forEach((bundle, idx) => {
    if (bundle.hasTbaSlot) {
      tbaBundles.push(bundle);
    }
    for (const slot of bundle.slots) {
      if (
        slot.isTba ||
        slot.startMinutes === null ||
        slot.endMinutes === null ||
        slot.endMinutes <= slot.startMinutes
      ) {
        continue;
      }
      if (slot.startMinutes < minStart) {
        minStart = Math.floor(slot.startMinutes / 60) * 60;
      }
      if (slot.endMinutes > maxEnd) {
        maxEnd = Math.ceil(slot.endMinutes / 60) * 60;
      }
      for (const day of slot.days) {
        blocks.push({
          bundle,
          slot,
          day,
          colorIdx: idx % CANVAS_COLORS.length,
        });
      }
    }
  });

  const hourCount = Math.max(1, (maxEnd - minStart) / 60);
  const hourHeight = 56;
  const gridHeight = hourCount * hourHeight;
  const tbaHeight = tbaBundles.length > 0 ? 58 : 0;
  const totalHeight = headerHeight + dayHeaderHeight + gridHeight + tbaHeight + padBottom;

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = totalHeight * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for PNG export.');
  }

  ctx.scale(dpr, dpr);

  // Background
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`Schedyul — ${planLabel}`, padX, 36);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
  const summaryLine = `Academic: ${schedule.metrics.academicUnits}u  ·  Non-Academic: ${
    schedule.metrics.nonAcademicUnits
  }u  ·  Free Days: ${
    schedule.metrics.freeDays.length > 0 ? schedule.metrics.freeDays.join(', ') : 'None'
  }  ·  Gaps: ${formatDurationMinutes(schedule.metrics.totalGapMinutes)}`;
  ctx.fillText(summaryLine, padX, 60);

  const gridLeft = padX;
  const gridTop = headerHeight;
  const gridWidth = width - padX * 2;
  const colWidth = (gridWidth - timeAxisWidth) / DAYS_OF_WEEK.length;

  // Grid Frame
  drawRoundedRect(ctx, gridLeft, gridTop, gridWidth, dayHeaderHeight + gridHeight, 12);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Day Headers
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 13px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  DAYS_OF_WEEK.forEach((day, idx) => {
    const cx = gridLeft + timeAxisWidth + idx * colWidth + colWidth / 2;
    ctx.fillText(DAY_LABELS[day], cx, gridTop + 24);
  });
  ctx.textAlign = 'left';

  // Horizontal hour lines & time axis labels
  const bodyTop = gridTop + dayHeaderHeight;
  for (let i = 0; i <= hourCount; i += 1) {
    const y = bodyTop + i * hourHeight;
    ctx.strokeStyle = i === 0 ? '#334155' : '#1e293b';
    ctx.beginPath();
    ctx.moveTo(gridLeft, y);
    ctx.lineTo(gridLeft + gridWidth, y);
    ctx.stroke();

    if (i < hourCount) {
      ctx.fillStyle = '#64748b';
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(formatMinutes12h(minStart + i * 60), gridLeft + 10, y + 16);
    }
  }

  // Vertical column dividers
  for (let i = 0; i < DAYS_OF_WEEK.length; i += 1) {
    const x = gridLeft + timeAxisWidth + i * colWidth;
    ctx.strokeStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(x, gridTop);
    ctx.lineTo(x, bodyTop + gridHeight);
    ctx.stroke();
  }

  // Class blocks
  for (const block of blocks) {
    const dayIdx = DAYS_OF_WEEK.indexOf(block.day);
    if (dayIdx < 0 || block.slot.startMinutes === null || block.slot.endMinutes === null) {
      continue;
    }
    const x = gridLeft + timeAxisWidth + dayIdx * colWidth + 5;
    const y = bodyTop + ((block.slot.startMinutes - minStart) / 60) * hourHeight + 2;
    const w = colWidth - 10;
    const h = Math.max(
      26,
      ((block.slot.endMinutes - block.slot.startMinutes) / 60) * hourHeight - 4,
    );
    const palette = CANVAS_COLORS[block.colorIdx];

    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const textMaxW = w - 14;
    ctx.fillStyle = palette.title;
    ctx.font = '700 12px system-ui, -apple-system, Segoe UI, sans-serif';
    const title = `${block.bundle.courseCode} ${block.bundle.displaySection} (${block.slot.componentType})`;
    ctx.fillText(truncateText(ctx, title, textMaxW), x + 7, y + 16);

    if (h >= 38) {
      ctx.fillStyle = palette.sub;
      ctx.font = '500 11px system-ui, -apple-system, Segoe UI, sans-serif';
      const timeRange = `${formatMinutes12h(block.slot.startMinutes)}–${formatMinutes12h(
        block.slot.endMinutes,
      )}`;
      ctx.fillText(truncateText(ctx, timeRange, textMaxW), x + 7, y + 32);
    }

    if (h >= 54) {
      const detail = block.bundle.activity
        ? `${block.bundle.activity} · ${block.slot.facility || 'TBA'}`
        : block.slot.facility || 'TBA';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '500 10px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(truncateText(ctx, detail, textMaxW), x + 7, y + 47);
    }
  }

  // TBA Footer Strip
  if (tbaBundles.length > 0) {
    const tbaTop = bodyTop + gridHeight + 14;
    ctx.fillStyle = '#67e8f9';
    ctx.font = '600 12px system-ui, -apple-system, Segoe UI, sans-serif';
    const tbaSummary = tbaBundles
      .map((b) => `${b.courseCode} (${b.displaySection})`)
      .join('  ·  ');
    ctx.fillText(
      truncateText(ctx, `TBA / Unscheduled: ${tbaSummary}`, gridWidth),
      gridLeft,
      tbaTop + 18,
    );
  }

  return canvas.toDataURL('image/png');
}

export function downloadSchedulePng(
  schedule: GeneratedSchedule,
  planLabel = 'Timetable',
): void {
  const dataUrl = renderScheduleToPngDataUrl(schedule, planLabel);
  const slug = planLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `schedyul-${slug || 'timetable'}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
