import { readingOrder } from "./arrange";
import { runHtml } from "./clipboard";
import { escapeHtml } from "../canvas/labelDom";
import { frameOutline } from "./frameIndex";
import { boundsOf, containsBox, frameBox, isBoxItem, textOf, type Box, type BoxItem, type Item } from "./model";
import type { Run } from "../../shared/boardItems";
import { outerBox } from "./rotation";
import { runsOf } from "./runs";
import { votableIds, type VoteResult } from "../session/voting";
import { t, tn } from "../i18n";

/** Sticky notes closer than this belong to one cluster. */
const CLUSTER_GAP = 30;

type Note = { runs: Run[]; votes: number };
type Cluster = { heading?: Note; notes: Note[] };
type Section = { title?: string; depth: number; texts: Note[]; clusters: Cluster[] };

const gapBetween = (a: Box, b: Box): number =>
  Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h);

function clustersOf(stickies: BoxItem[]): BoxItem[][] {
  const rooms = new Map(stickies.map((item) => [item, outerBox(item)]));
  const near = (a: BoxItem, b: BoxItem): boolean =>
    (a.group !== undefined && a.group === b.group) || gapBetween(rooms.get(a)!, rooms.get(b)!) < CLUSTER_GAP;
  const left = new Set(stickies);
  const clusters: BoxItem[][] = [];
  for (const first of stickies) {
    if (!left.delete(first)) continue;
    const cluster = [first];
    for (const member of cluster)
      for (const other of left)
        if (near(member, other)) {
          left.delete(other);
          cluster.push(other);
        }
    clusters.push(cluster);
  }
  return readingOrder(clusters.map((members) => ({ ...boundsOf(members)!, members }))).map(({ members }) => members);
}

/** The only note of a cluster whose color no other note in it has. */
function headingOf(cluster: BoxItem[]): BoxItem | undefined {
  if (cluster.length < 3) return undefined;
  const colorOf = (item: BoxItem): string => (item.kind === "sticky" ? item.color : "");
  const perColor = new Map<string, number>();
  for (const item of cluster) perColor.set(colorOf(item), (perColor.get(colorOf(item)) ?? 0) + 1);
  const single = cluster.filter((item) => perColor.get(colorOf(item)) === 1);
  return single.length === 1 && textOf(single[0]).trim() ? single[0] : undefined;
}

/** Each item's total from the newest vote it was part of. */
function votesOf(items: Item[], results: VoteResult[]): Map<string, number> {
  const votes = new Map<string, number>();
  for (const result of [...results].sort((a, b) => b.endedAt - a.endedAt)) {
    for (const id of new Set([...Object.keys(result.totals), ...votableIds(items, result.scope)]))
      if (!votes.has(id)) votes.set(id, Object.hasOwn(result.totals, id) ? result.totals[id] : 0);
  }
  return votes;
}

/**
 * The words of the items `ids` by frame and cluster. Frames are named when one of them is selected itself or the
 * items lie in different ones.
 */
function sectionsOf(items: Item[], ids: ReadonlySet<string>, results: VoteResult[]): Section[] {
  const votes = votesOf(items, results);
  const frames = items.flatMap((item) => (item.kind === "frame" ? [{ id: item.id, box: frameBox(item) }] : []));
  frames.sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
  const inside = new Map<string | undefined, BoxItem[]>();
  for (const item of items) {
    if (!ids.has(item.id) || !isBoxItem(item)) continue;
    if (item.kind === "frame") {
      inside.set(item.id, inside.get(item.id) ?? []);
      continue;
    }
    if (!textOf(item).trim()) continue;
    const middle = { x: item.x + item.w / 2, y: item.y + item.h / 2, w: 0, h: 0 };
    const frame = frames.find(({ box }) => containsBox(box, middle))?.id;
    inside.set(frame, [...(inside.get(frame) ?? []), item]);
  }
  const noteOf = (item: BoxItem): Note => ({ runs: runsOf(item), votes: votes.get(item.id) ?? 0 });
  const section = (title: string | undefined, depth: number, content: BoxItem[]): Section => ({
    ...(title === undefined ? {} : { title }),
    depth,
    texts: readingOrder(content.filter((item) => item.kind !== "sticky")).map(noteOf),
    clusters: clustersOf(content.filter((item) => item.kind === "sticky")).map((cluster) => {
      const heading = headingOf(cluster);
      const notes = readingOrder(cluster.filter((item) => item !== heading)).map(noteOf);
      return { ...(heading ? { heading: noteOf(heading) } : {}), notes: notes.sort((a, b) => b.votes - a.votes) };
    }),
  });
  const named = inside.size > 1 || frames.some(({ id }) => ids.has(id));
  const listed = frameOutline(items).filter(({ id }) => inside.has(id));
  const top = Math.min(...listed.map(({ depth }) => depth));
  const sections = listed.map(({ id, title, depth }) => section(named ? title : undefined, depth - top, inside.get(id)!));
  const outside = inside.get(undefined);
  if (outside) sections.push(section(named ? t("Not in a frame") : undefined, 0, outside));
  return sections;
}

type Writer = {
  heading(text: string, level: number): string;
  strong(text: string): string;
  paragraph(text: string): string;
  list(notes: string[]): string;
  text(runs: Run[]): string;
  between: string;
};

/** What starts a heading, quote or list in Markdown, after the spaces or digits before it. */
const BLOCK_MARK = /^(\s*)(#{1,6}(?=\s|$)|[-+>](?=\s)|\d+(?=[.)]\s))/gm;
const INLINE_MARK = /`|\*(?=\S)|(?<=\S)\*|\b_|_\b|<(?=[a-z/!])|\[(?=[^\]\n]*\]\()|\\(?=[!-/:-@[-`{-~])/gi;

/** `text` so that Markdown shows it as it is; what cannot be taken for markup stays untouched. */
const escapeMarkdown = (text: string): string =>
  text
    .replace(INLINE_MARK, "\\$&")
    .replace(BLOCK_MARK, (_, space: string, mark: string) => (/\d/.test(mark) ? `${space}${mark}\\` : `${space}\\${mark}`));

const PLAIN: Writer = {
  heading: (text, level) => `${"#".repeat(level)} ${escapeMarkdown(text)}`,
  strong: (text) => `**${text}**`,
  paragraph: (text) => text,
  list: (notes) => notes.map((note) => `- ${note}`).join("\n"),
  text: (runs) => escapeMarkdown(runs.map((run) => run.insert).join("")),
  between: "\n\n",
};

const HTML: Writer = {
  heading: (text, level) => `<h${level}>${escapeHtml(text)}</h${level}>`,
  strong: (text) => `<p><strong>${text}</strong></p>`,
  paragraph: (text) => `<p>${text}</p>`,
  list: (notes) => `<ul>${notes.map((note) => `<li>${note}</li>`).join("")}</ul>`,
  text: (runs) => runs.map(runHtml).join(""),
  between: "",
};

function write(sections: Section[], writer: Writer): string {
  const voted = (text: string, votes: number): string => (votes > 0 ? `${text} (${tn(votes, "1 vote", "{count} votes")})` : text);
  const whole = ({ runs, votes }: Note): string => voted(writer.text(runs).trim(), votes);
  const line = ({ runs, votes }: Note): string =>
    voted(writer.text(runs.map((run) => ({ ...run, insert: run.insert.replace(/\s+/g, " ") }))).trim(), votes);
  const blocks: string[] = [];
  for (const { title, depth, texts, clusters } of sections) {
    if (title !== undefined) blocks.push(writer.heading(title, Math.min(6, depth + 2)));
    for (const note of texts) blocks.push(writer.paragraph(whole(note)));
    for (const { heading, notes } of clusters) {
      if (heading) blocks.push(writer.strong(line(heading)));
      blocks.push(writer.list(notes.map(line)));
    }
  }
  return blocks.join(writer.between);
}

/** What other apps paste for several copied items: their words in reading order, with clusters and vote totals. */
export function selectionText(items: Item[], ids: ReadonlySet<string>, results: VoteResult[]): { html: string; text: string } {
  const sections = sectionsOf(items, ids, results);
  return { html: write(sections, HTML), text: write(sections, PLAIN) };
}
