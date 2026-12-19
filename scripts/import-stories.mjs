#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_STORIES_DIR =
  'C:\\Users\\ryang\\Downloads\\Stories-20261219T043601Z-1-001\\Stories';
const DEFAULT_COVERS_DIR = 'G:\\My Drive\\Dusk Ink Reads\\Covers';

const STORIES_CONTENT_DIR = path.join(ROOT, 'src', 'content', 'stories');
const CHAPTERS_CONTENT_DIR = path.join(ROOT, 'src', 'content', 'chapters');
const PUBLIC_COVERS_DIR = path.join(ROOT, 'public', 'covers');

// Known alias mappings where an existing published slug differs slightly from the .docx filename.
const SLUG_ALIASES = {
  'second-spring-at-the-noodle-shop': 'second-spring-noodle-shop',
};

function parseArgs(argv) {
  const opts = {
    storiesDir: DEFAULT_STORIES_DIR,
    coversDir: null,
    limit: null,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--stories' && argv[i + 1]) {
      opts.storiesDir = argv[++i];
    } else if (arg === '--covers' && argv[i + 1]) {
      opts.coversDir = argv[++i];
    } else if (arg === '--limit' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0) {
        throw new Error(`Invalid --limit value: ${argv[i]}`);
      }
      opts.limit = n;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/import-stories.mjs [options]

Options:
  --stories <dir>   Path to folder containing .docx story files
  --covers <dir>    Path to folder containing .jpg cover images
  --limit <N>       Maximum number of unpublished stories to import
  --dry-run         Preview actions without writing any files
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function findCoversDir(explicitDir) {
  if (explicitDir) {
    if (!fs.existsSync(explicitDir)) {
      throw new Error(`Covers folder not found: ${explicitDir}`);
    }
    return explicitDir;
  }

  if (fs.existsSync(DEFAULT_COVERS_DIR)) {
    return DEFAULT_COVERS_DIR;
  }

  const userProfile = process.env.USERPROFILE || '';
  const candidates = [];
  if (userProfile) {
    candidates.push(
      path.join(userProfile, 'Google Drive', 'Dusk Ink Reads', 'Covers'),
      path.join(userProfile, 'My Drive', 'Dusk Ink Reads', 'Covers'),
      path.join(userProfile, 'OneDrive', 'Dusk Ink Reads', 'Covers'),
      path.join(userProfile, 'Downloads', 'Dusk Ink Reads', 'Covers')
    );
  }
  for (let code = 67; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    if (drive === 'G:\\') continue;
    candidates.push(
      path.join(drive, 'My Drive', 'Dusk Ink Reads', 'Covers'),
      path.join(drive, 'Dusk Ink Reads', 'Covers')
    );
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Covers folder not found at "${DEFAULT_COVERS_DIR}" or common synced locations on local drives.`
  );
}

/**
 * Normalize a .docx filename (or title) to a lowercase kebab-case slug.
 * Google Drive exports turn apostrophes into underscores (e.g. Chang_an, Ferryman_s),
 * so underscores inside words are removed before converting separators to hyphens.
 */
function toSlug(name) {
  const base = name.replace(/\.docx$/i, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const collapsed = base
    // Remove apostrophes (straight/curly) and backticks
    .replace(/['’`]/g, '')
    // Remove underscores sitting inside words (Ferryman_s -> Ferrymans, Chang_an -> Changan, Didn_t -> Didnt)
    .replace(/([A-Za-z0-9])_([A-Za-z0-9])/g, '$1$2')
    // Any remaining underscores become spaces
    .replace(/_/g, ' ');

  return collapsed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Restore clean display title from an exported .docx filename.
 */
function toDisplayTitle(filename) {
  return filename
    .replace(/\.docx$/i, '')
    .replace(/([A-Za-z])_([A-Za-z])/g, "$1'$2")
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rdquo;/g, '”')
    .replace(/&ldquo;/g, '“')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function inlineHtmlToMarkdown(html) {
  let text = html;
  // Remove Google Docs anchor tags / empty links
  text = text.replace(/<a\b[^>]*>\s*<\/a>/gi, '');
  text = text.replace(/<a\b[^>]*>(.*?)<\/a>/gis, '$1');
  // Preserve line breaks inside paragraphs (soft breaks in Word/Docs)
  text = text.replace(/<br\s*\/?>/gi, '  \n');
  // Convert emphasis/strong tags
  text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => {
    const trimmed = inner.trim();
    return trimmed ? `**${trimmed}**` : '';
  });
  text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => {
    const trimmed = inner.trim();
    return trimmed ? `*${trimmed}*` : '';
  });
  // Strip any remaining inline tags
  text = text.replace(/<[^>]+>/g, '');
  // Clean up accidental empty emphasis markers split across <br />
  text = text.replace(/\*\*\s*\*\*/g, '').replace(/\*\s*\*/g, '');
  // Decode entities
  text = decodeHtmlEntities(text);
  // Normalize whitespace per line while keeping intentional line breaks
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, '').replace(/^[ \t]+/g, ''))
    .join('  \n')
    .replace(/(?:  \n){2,}/g, '\n\n')
    .trim();
}

function stripMarkdown(md) {
  return md
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/  \n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlToBlocks(html) {
  const blocks = [];
  const blockRegex = /<(h[1-6]|p|blockquote|li|hr)\b[^>]*>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;
  let match;
  while ((match = blockRegex.exec(html)) !== null) {
    const full = match[0];
    if (/^<hr\s*\/?>$/i.test(full)) {
      blocks.push({ tag: 'hr', md: '---', plain: '---' });
      continue;
    }
    const tag = (match[1] || '').toLowerCase();
    const inner = match[2] || '';
    const md = inlineHtmlToMarkdown(inner);
    if (!md) continue;
    const plain = stripMarkdown(md);
    if (!plain) continue;
    blocks.push({ tag, md, plain });
  }
  return blocks;
}

const CHAPTER_HEADING_RE = /^(?:chapter|ch\.?)\s+(\d+)(?:\s*[:\-–—.]\s*(.*))?$/i;

function parseDocxBlocks(blocks) {
  const preamble = [];
  const chapters = [];
  let current = null;

  for (const block of blocks) {
    // Handle scene-break markers cleanly
    if (block.tag === 'hr' || /^(?:\*\s*\*\s*\*|---\s*|❖)$/.test(block.plain)) {
      if (current) current.paragraphs.push('---');
      continue;
    }

    const headingMatch = block.plain.length <= 160 ? block.plain.match(CHAPTER_HEADING_RE) : null;
    if (headingMatch) {
      if (current) chapters.push(current);
      const num = Number(headingMatch[1]);
      const subtitle = (headingMatch[2] || '').trim();
      const title = subtitle ? `Chapter ${num}: ${subtitle}` : `Chapter ${num}`;
      current = {
        chapterNumber: num,
        title,
        paragraphs: [],
      };
      continue;
    }

    if (current) {
      current.paragraphs.push(block.md);
    } else {
      preamble.push(block.plain);
    }
  }

  if (current) chapters.push(current);

  // Drop trailing blank/divider-only markers if any
  for (const ch of chapters) {
    while (ch.paragraphs.length && ch.paragraphs[ch.paragraphs.length - 1] === '---') {
      ch.paragraphs.pop();
    }
    while (ch.paragraphs.length && ch.paragraphs[0] === '---') {
      ch.paragraphs.shift();
    }
  }

  // Fallback: if no explicit chapter headings existed, keep entire text as Chapter 1
  if (chapters.length === 0 && preamble.length > 0) {
    chapters.push({
      chapterNumber: 1,
      title: 'Chapter 1',
      paragraphs: blocks.map((b) => b.md).filter(Boolean),
    });
    preamble.length = 0;
  }

  // Deduplicate/validate sequential numbering warnings are checked by caller
  return { preamble, chapters };
}

function truncateAtSentence(text, maxLen) {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen);
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '), slice.lastIndexOf('—'));
  if (lastStop > maxLen * 0.45) {
    return slice.slice(0, lastStop + 1).replace(/—$/, '…').trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim() + '…';
}

function parsePreambleMeta(preamble) {
  const meta = { genre: null, trope: null, setting: null };
  for (const line of preamble) {
    if (!line.includes('·')) continue;
    const parts = line.split('·').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.length <= 4) {
      const gRaw = parts[0].toLowerCase();
      if (/rebirth/.test(gRaw)) meta.genre = 'Rebirth';
      else if (/xianxia|cultivation/.test(gRaw)) meta.genre = 'Xianxia';
      else if (/historical/.test(gRaw)) meta.genre = 'Historical';
      else if (/romance/.test(gRaw)) meta.genre = 'Sad Romance';
      if (parts.length >= 3) {
        meta.trope = parts[1];
        const third = parts[2];
        // Ignore trope-like third segments (e.g. "Power Progression") so setting inference uses title/text
        if (!/\b(progression|slow burn|angst|cozy|warm|redemption|revenge|healed|romance|second chance)\b/i.test(third)) {
          meta.setting = third;
        }
      } else if (parts.length === 2) {
        if (meta.genre) meta.trope = parts[1];
        else meta.setting = parts[1];
      }
      break;
    }
  }
  return meta;
}

function buildHookAndSynopsis(preamble, chapters) {
  // Filter out title, metadata (Genre · Trope · Setting), and pure label lines in preamble
  const usablePreamble = preamble.filter(
    (p) =>
      p.length > 45 &&
      !p.includes('·') &&
      !/^(by|author|genre|setting|word count|status)\s*:/i.test(p)
  );
  const ch1Plain = (chapters[0]?.paragraphs || [])
    .filter((p) => p !== '---')
    .map((p) => stripMarkdown(p))
    .filter((p) => p.length > 25);

  const source = usablePreamble.length > 0 ? usablePreamble : ch1Plain;
  const hook = truncateAtSentence(source[0] || '', 230);

  let synopsis = '';
  for (const para of source.slice(0, 4)) {
    if (!synopsis) {
      synopsis = para;
    } else if (synopsis.length + para.length + 1 <= 520) {
      synopsis += ' ' + para;
    } else {
      break;
    }
    if (synopsis.length >= 260) break;
  }
  synopsis = truncateAtSentence(synopsis || hook, 540);

  return { hook, synopsis };
}

function inferGenre(title, chapters) {
  const sample = (
    title +
    ' ' +
    (chapters[0]?.paragraphs || []).slice(0, 12).map(stripMarkdown).join(' ') +
    ' ' +
    chapters.map((c) => c.title).join(' ')
  ).toLowerCase();

  // Xianxia / cultivation indicators
  if (
    /\b(xianxia|cultivat|immortal|inner-sect|outer-sect|sect|talisman|spiritual root|tribulation|sword tomb|ash peak|dao|nascent soul|elixir|demon sect|foundation establishment|golden core|celestial|heavenly)\b/.test(
      sample
    )
  ) {
    return 'Xianxia';
  }

  // Rebirth / second-chance indicators (check before Historical so 1990s/2000s rebirth stories classify accurately)
  if (
    /\b(rebirth|in my first life|first life|second life|second spring|second chance|past life|reborn|divorce papers|when i opened my eyes)\b/.test(
      sample
    )
  ) {
    return 'Rebirth';
  }

  // Historical / imperial indicators (strict period signals only)
  if (
    /\b(chang'an|chang’an|changan|dynasty|emperor|empress|imperial|palace|eunuch|conscript|curfew|tang dynasty|song dynasty|ming dynasty|liang dynasty|han dynasty|qing dynasty|shangyuan|magistrate|sedan chair|silver tael|taels|yangzhou|salt-carrier|salt carrier|lantern maker|stone mason)\b/.test(
      sample
    )
  ) {
    return 'Historical';
  }

  return 'Sad Romance';
}

const KNOWN_SETTINGS = [
  [/chang['’]?an/i, "Chang'an"],
  [/chengdu/i, 'Chengdu'],
  [/nanjing/i, 'Nanjing'],
  [/xiamen/i, 'Xiamen Harbor'],
  [/gulangyu/i, 'Gulangyu Island'],
  [/zhoushan/i, 'Zhoushan Harbor'],
  [/harbin/i, 'Harbin'],
  [/qingdao/i, 'Qingdao Station'],
  [/kunming/i, 'Kunming'],
  [/dali/i, 'Dali'],
  [/yangzhou/i, 'Yangzhou'],
  [/west lake/i, 'Hangzhou · West Lake'],
  [/qinhuai/i, 'Nanjing · Qinhuai Street'],
  [/yellow river/i, 'Yellow River'],
  [/ash peak/i, 'Ash Peak Sect'],
  [/sword tomb/i, 'Ten-Thousand-Sword Tomb'],
  [/seventh pavilion/i, 'Seventh Pavilion'],
  [/wuzhen/i, 'Wuzhen'],
  [/suzhou/i, 'Suzhou'],
  [/hangzhou/i, 'Hangzhou'],
  [/shanghai/i, 'Shanghai'],
  [/beijing/i, 'Beijing'],
  [/chongqing/i, 'Chongqing'],
  [/luoyang/i, 'Luoyang'],
  [/guangzhou/i, 'Guangzhou'],
  [/xi['’]?an/i, "Xi'an"],
  [/pinewood mill/i, 'Pinewood Mill'],
  [/coal-town four/i, 'Coal-Town Four'],
  [/old alley seven/i, 'Old Alley Seven'],
  [/old cinema nine/i, 'Old Cinema Nine'],
  [/platform six/i, 'Platform Six'],
  [/ward four/i, 'Ward Four'],
  [/locksmith['’]?s alley/i, "Locksmith's Alley"],
];

function inferSetting(title, chapters) {
  for (const [re, label] of KNOWN_SETTINGS) {
    if (re.test(title)) return label;
  }
  const opening = (chapters[0]?.paragraphs || []).slice(0, 8).map(stripMarkdown).join(' ');
  for (const [re, label] of KNOWN_SETTINGS) {
    if (re.test(opening)) return label;
  }
  const inCityMatch = opening.match(
    /\bin\s+(?:old\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*(?:,|\.|—|Prefecture|Station|Harbor|County)/
  );
  if (inCityMatch && !/^(The|This|That|His|Her|My|Our|January|February|March|April|May|June|July|August|September|October|November|December)$/.test(inCityMatch[1])) {
    return inCityMatch[1];
  }
  return 'Quiet Corners';
}

function inferTrope(genre, title) {
  const t = title.toLowerCase();
  if (genre === 'Xianxia') {
    if (/furnace/.test(t)) return 'Hidden Mastery · Quiet Departure';
    if (/gatekeeper|tomb/.test(t)) return 'Forgotten Guardian · Sword Sect';
    return 'Cultivation · Quiet Reckoning';
  }
  if (genre === 'Historical') {
    if (/lantern/.test(t)) return 'Long Wait · Palace Walls';
    if (/ink|pavilion/.test(t)) return 'Brush & Ink · Court Shadows';
    if (/salt/.test(t)) return 'River Roads · Quiet Grit';
    if (/mason|ledger/.test(t)) return 'Stone & Ledger · Unspoken Debt';
    if (/bridge/.test(t)) return 'Floodwater · Steadfast Duty';
    return 'Period Drama · Quiet Devotion';
  }
  if (genre === 'Rebirth') {
    if (/second/.test(t)) return 'Second Chance · Quiet Rebuild';
    return 'Do-Over · Warmer Route';
  }
  if (/unsent|postcard/.test(t)) return 'Missed Timing · Unsent Letters';
  if (/ferry|harbor|rooftop/.test(t)) return 'Coastal Dusk · Quiet Devotion';
  if (/baker|noodle|tea|orchid|florist|tailor|bookbinder|piano|watchmaker|glass|cinema|locksmith/.test(t)) {
    return 'Everyday Craft · Quiet Love';
  }
  return 'Bittersweet · Unseen Sacrifice';
}

function yamlString(val) {
  return `"${String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function countWords(paragraphs) {
  return paragraphs
    .filter((p) => p !== '---')
    .map(stripMarkdown)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

function loadExistingStories() {
  const existingSlugs = new Set();
  const existingTitleSlugs = new Set();
  let maxOrder = 0;

  if (fs.existsSync(STORIES_CONTENT_DIR)) {
    const files = fs.readdirSync(STORIES_CONTENT_DIR).filter((f) => f.endsWith('.json'));
    for (const file of files) {
      const slug = file.replace(/\.json$/i, '');
      existingSlugs.add(slug);
      try {
        const data = JSON.parse(fs.readFileSync(path.join(STORIES_CONTENT_DIR, file), 'utf8'));
        if (typeof data.title === 'string') {
          existingTitleSlugs.add(toSlug(data.title));
        }
        if (typeof data.order === 'number' && data.order > maxOrder) {
          maxOrder = data.order;
        }
      } catch (err) {
        console.warn(`WARN: Could not parse existing story JSON "${file}": ${err.message}`);
      }
    }
  }

  return { existingSlugs, existingTitleSlugs, maxOrder };
}

function findCoverFile(coversDir, slug) {
  const entries = fs.readdirSync(coversDir, { withFileTypes: true }).filter((e) => e.isFile());
  const lowerTarget = `${slug}.jpg`;
  const exact = entries.find((e) => e.name.toLowerCase() === lowerTarget);
  if (exact) return path.join(coversDir, exact.name);
  const alt = entries.find((e) => {
    const base = path.parse(e.name).name.toLowerCase();
    const ext = path.parse(e.name).ext.toLowerCase();
    return base === slug && (ext === '.jpeg' || ext === '.png' || ext === '.webp');
  });
  return alt ? path.join(coversDir, alt.name) : null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.storiesDir)) {
    throw new Error(`Stories folder not found: ${opts.storiesDir}`);
  }
  const coversDir = findCoversDir(opts.coversDir);
  const today = new Date().toISOString().slice(0, 10);

  console.log(`Stories dir : ${opts.storiesDir}`);
  console.log(`Covers dir  : ${coversDir}`);
  console.log(`Mode        : ${opts.dryRun ? 'DRY RUN (no files written)' : 'IMPORT'}`);
  if (opts.limit !== null) console.log(`Limit       : ${opts.limit} unpublished stories`);
  console.log('');

  const { existingSlugs, existingTitleSlugs, maxOrder } = loadExistingStories();
  const docxFiles = fs
    .readdirSync(opts.storiesDir)
    .filter((f) => /\.docx$/i.test(f) && !f.startsWith('~$'))
    .sort((a, b) => a.localeCompare(b));

  const skipped = [];
  const toImport = [];

  for (const filename of docxFiles) {
    const rawSlug = toSlug(filename);
    const resolvedSlug = SLUG_ALIASES[rawSlug] || rawSlug;
    if (existingSlugs.has(resolvedSlug) || existingTitleSlugs.has(rawSlug)) {
      skipped.push({ filename, slug: resolvedSlug });
      continue;
    }
    toImport.push({ filename, slug: resolvedSlug, title: toDisplayTitle(filename) });
  }

  const batch = opts.limit !== null ? toImport.slice(0, opts.limit) : toImport;

  console.log(`Found ${docxFiles.length} .docx files: ${skipped.length} existing (will skip), ${toImport.length} unpublished.`);
  if (skipped.length) {
    console.log('\nSkipping existing published stories:');
    for (const s of skipped) {
      console.log(`  - [SKIP] ${s.filename} -> ${s.slug}`);
    }
  }

  if (!opts.dryRun) {
    fs.mkdirSync(STORIES_CONTENT_DIR, { recursive: true });
    fs.mkdirSync(CHAPTERS_CONTENT_DIR, { recursive: true });
    fs.mkdirSync(PUBLIC_COVERS_DIR, { recursive: true });
  }

  let nextOrder = maxOrder + 1;
  let totalChapters = 0;
  let coversMatched = 0;
  const missingCovers = [];
  const headingWarnings = [];

  console.log(`\n${opts.dryRun ? 'Previewing' : 'Importing'} ${batch.length} unpublished stories:`);

  for (const item of batch) {
    const docxPath = path.join(opts.storiesDir, item.filename);
    const { value: html } = await mammoth.convertToHtml({ path: docxPath });
    const blocks = htmlToBlocks(html);
    const { preamble, chapters } = parseDocxBlocks(blocks);

    // Check sequential numbering sanity
    const nums = chapters.map((c) => c.chapterNumber);
    const expected = chapters.map((_, i) => i + 1);
    const isSequential = nums.every((n, i) => n === expected[i]);
    if (!isSequential) {
      headingWarnings.push(`${item.slug}: non-sequential chapter numbers [${nums.join(', ')}]`);
    }
    if (chapters.length < 2) {
      headingWarnings.push(`${item.slug}: only ${chapters.length} chapter detected`);
    }

    const meta = parsePreambleMeta(preamble);
    const { hook, synopsis } = buildHookAndSynopsis(preamble, chapters);
    const genre = meta.genre || inferGenre(item.title, chapters);
    const setting = meta.setting || inferSetting(item.title, chapters);
    const trope = meta.trope || inferTrope(genre, item.title);

    const coverSrc = findCoverFile(coversDir, item.slug);
    const coverExt = coverSrc ? path.extname(coverSrc).toLowerCase() : '.jpg';
    const coverPublicPath = `/covers/${item.slug}${coverExt === '.jpeg' ? '.jpg' : coverExt}`;
    const coverDest = path.join(PUBLIC_COVERS_DIR, `${item.slug}${coverExt === '.jpeg' ? '.jpg' : coverExt}`);

    if (coverSrc) {
      coversMatched++;
    } else {
      missingCovers.push(item.slug);
      console.warn(`  ! [WARN] Missing cover for "${item.slug}" (expected ${item.slug}.jpg)`);
    }

    const storyData = {
      title: item.title,
      genre,
      status: 'Complete',
      setting,
      trope,
      hook,
      synopsis,
      cover: coverPublicPath,
      featured: false,
      order: nextOrder++,
    };

    const storyJsonPath = path.join(STORIES_CONTENT_DIR, `${item.slug}.json`);
    const totalWords = chapters.reduce((sum, ch) => sum + countWords(ch.paragraphs), 0);

    console.log(
      `  + [${opts.dryRun ? 'PLAN' : 'OK'}] ${item.slug} | "${item.title}" | ${genre} | ${setting} | ${chapters.length} ch (${totalWords} words) | cover: ${coverSrc ? 'YES' : 'MISSING'}`
    );

    if (!opts.dryRun) {
      fs.writeFileSync(storyJsonPath, JSON.stringify(storyData, null, 2) + '\n', 'utf8');

      for (const ch of chapters) {
        const chNumPadded = String(ch.chapterNumber).padStart(2, '0');
        const chPath = path.join(CHAPTERS_CONTENT_DIR, `${item.slug}-ch-${chNumPadded}.md`);
        const readingMinutes = Math.max(1, Math.round(countWords(ch.paragraphs) / 220));
        const frontmatter = [
          '---',
          `title: ${yamlString(ch.title)}`,
          `storySlug: ${yamlString(item.slug)}`,
          `chapterNumber: ${ch.chapterNumber}`,
          `readingMinutes: ${readingMinutes}`,
          `publishedDate: ${yamlString(today)}`,
          '---',
        ].join('\n');
        const body = ch.paragraphs.join('\n\n').trim();
        fs.writeFileSync(chPath, `${frontmatter}\n\n${body}\n`, 'utf8');
      }

      if (coverSrc) {
        fs.copyFileSync(coverSrc, coverDest);
      }
    }

    totalChapters += chapters.length;
  }

  console.log('\n=== SUMMARY ===');
  console.log(`Skipped existing : ${skipped.length}`);
  console.log(`${opts.dryRun ? 'Planned import   ' : 'Imported stories '}: ${batch.length}`);
  console.log(`Total chapters   : ${totalChapters}`);
  console.log(`Covers matched   : ${coversMatched}/${batch.length}`);
  if (missingCovers.length) {
    console.log(`Missing covers   : ${missingCovers.join(', ')}`);
  }
  if (headingWarnings.length) {
    console.log('Chapter warnings :');
    for (const w of headingWarnings) console.log(`  - ${w}`);
  } else {
    console.log('Chapter warnings : none (all chapters clean & sequential)');
  }
}

main().catch((err) => {
  console.error('Import failed:', err.message);
  process.exit(1);
});
