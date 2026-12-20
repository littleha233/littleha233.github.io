const { createHash } = require('node:crypto');

// Older lessons use unrelated slugs, chapter numbers or a separate introduction.
const collections = [
  { id: 'wallet', name: '现代密码学与钱包安全', intro: 'cryptography-wallet-series', slug: /^crypto-(\d+)(?:-(\d+))?-/ },
  { id: 'quantum', name: '量子计算' },
  { id: 'pqc', name: '后量子密码学学习手册', prefix: '后量子密码学', intro: 'pqc-handbook', slug: /^pqc-(\d+)-/ },
  { id: 'pqc-advanced', name: '后量子密码学进阶与钱包工程实战', prefix: '后量子密码学进阶', intro: 'pqc-advanced-guide', slug: /^pqc-advanced-(\d+)-/ },
  { id: 'luna-hsm', name: 'Luna HSM 实战指南', prefix: 'Luna HSM', intro: 'luna-hsm' },
  { id: 'aandds', name: 'AandDS 密码学精选', intro: 'aandds-crypto-selection', slug: /^aandds-(\d+)-/ },
];

function lessonNumber(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const digit = n => '零一二三四五六七八九'.indexOf(n);
  if (!value.includes('十')) return digit(value);
  const [tens, units] = value.split('十');
  return (tens ? digit(tens) : 1) * 10 + digit(units);
}

function identify({ slug, title }) {
  for (const collection of collections) {
    if (collection.intro === slug && slug) return { collection, order: [0] };
    const match = collection.slug?.exec(slug);
    if (match) return { collection, order: [+match[1], Number(match[2] || 0)] };
  }
  const match = title.match(/^(.+?)\s*第\s*(\d+|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])\s*[课章节篇](?=[\s：:｜|、]|$)/)
    || title.match(/^(.+?)\s+(\d{1,3})\s*[｜|]/)
    || title.match(/^(量子计算)\s*(\d+)\s*[：:]/);
  if (!match) return;
  const name = match[1].trim();
  const collection = collections.find(c => c.name === name || c.prefix === name)
    || { name, id: 'series-' + createHash('sha256').update(name).digest('hex').slice(0, 12) };
  return { collection, order: [lessonNumber(match[2])] };
}

function catalog(posts) {
  const series = new Map(), categories = new Map(), membership = new Map(), ranks = new Map();
  const groups = [];
  // Input is newest first. Keep each series at its latest publication, then sort inside it.
  for (const post of posts) {
    const info = identify(post);
    if (!info) {
      groups.push([{ post }]);
    } else {
      const { collection, order } = info;
      if (!series.has(collection.id)) {
        const entries = [];
        groups.push(entries);
        series.set(collection.id, { ...collection, path: 'reading/' + collection.id + '/', entries });
      }
      series.get(collection.id).entries.push({ post, order });
    }
    if (post.indexing === false) continue;
    const category = post.categories.toArray().find(c => !c.parent) || { name: '未分类' };
    if (!categories.has(category.name)) categories.set(category.name, {
      name: category.name, path: category.path, total: 0, singles: [], series: new Set()
    });
    const section = categories.get(category.name);
    section.total++;
    if (info) section.series.add(series.get(info.collection.id));
    else section.singles.push(post);
  }
  for (const entries of groups) {
    entries.sort((a, b) => a.order[0] - b.order[0] || (a.order[1] || 0) - (b.order[1] || 0));
    for (const { post } of entries) ranks.set(post.slug, ranks.size);
  }
  const books = [...series.values()];
  for (const book of books) {
    book.entries = book.entries.filter(({ post }) => post.indexing !== false);
    book.entries.forEach(({ post }, index) => membership.set(post.slug, { book, index }));
    // Reuse the chapter names from the existing multi-level table of contents.
    if (book.id === 'wallet') {
      const intro = book.entries.find(e => e.post.slug === book.intro)?.post;
      const titles = [...(intro?._content || '').matchAll(/^## ([一二三四五六七八九十]+)、(.+)$/gm)];
      const chapters = new Map(titles.map(([, num, title]) => [lessonNumber(num), title]));
      book.chapters = new Map();
      for (const entry of book.entries) {
        const [number] = entry.order;
        if (!chapters.has(number) || book.chapters.has(number)) continue;
        entry.chapter = chapters.get(number);
        book.chapters.set(number, entry.chapter);
      }
    }
  }
  const sections = [...categories.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh'));
  return {
    ranks, membership, sections, books: books.filter(book => book.entries.length),
    total: sections.reduce((n, c) => n + c.total, 0),
    singles: sections.reduce((n, c) => n + c.singles.length, 0)
  };
}

module.exports = { catalog, identify };
