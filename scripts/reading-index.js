const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { catalog } = require('../reading/catalog');
const { url_for } = require('hexo-util');

let index;
hexo.model('Post').schema.virtual('readingRank').get(function () {
  return index?.ranks.get(this.slug) ?? Number.MAX_SAFE_INTEGER;
});
hexo.extend.helper.register('reading_index', () => index);
hexo.extend.injector.register('head_end', () =>
  `<link rel="stylesheet" href="${url_for.call(hexo, '/css/reading-index.css')}">`
);

hexo.extend.filter.register('before_generate', async () => {
  const posts = hexo.locals.get('posts').sort('-date').toArray();
  // Cover Markdown added outside Studio without rewriting its front matter.
  for (const post of posts) {
    if (post.categories.length || post.indexing === false) continue;
    const { suggest } = require('../studio/core.mjs');
    await post.setCategories(suggest({ title: post.title, body: post._content }).categories);
  }
  hexo.locals.invalidate();
  index = catalog(hexo.locals.get('posts').sort('-date').toArray());
  const widgets = hexo.theme.config.widgets;
  widgets.books = {
    layout: 'linklist', title: '系列阅读',
    items: index.books.map(book => ({ title: book.name, url: url_for.call(hexo, book.path) }))
  };
}, 20);

// Extend Stellar's partials once, keeping the original views for ordinary posts and pages.
hexo.once('generateBefore', () => {
  const theme = hexo.theme;
  const view = name => readFileSync(join(hexo.base_dir, 'reading', name + '.ejs'), 'utf8');
  const nav = '_partial/main/navbar/nav_tabs_blog.ejs';
  const next = '_partial/main/article/read_next.ejs';
  theme.setView('reading.ejs', view('index'));
  theme.setView('_partial/widgets/sections.ejs', view('sections'));
  theme.setView(nav, theme.getView(nav).data._content + view('overview'));
  theme.setView('stellar-next.ejs', theme.getView(next).data);
  theme.setView(next, view('next'));
  theme.i18n.set('zh-CN', { ...theme.i18n.get('zh-CN'), 'btn.recent_publish': '全部文章' });
});

hexo.extend.generator.register('reading', () => [null, ...index.books].map(book => ({
  path: book?.path || 'reading/',
  layout: 'reading',
  data: {
    layout: 'reading', title: book?.name || '阅读索引', menu_id: 'reading',
    leftbar: 'welcome, books', rightbar: 'sections', book
  }
})));
