import { config, fields, collection } from '@keystatic/core';

const githubOwner = import.meta.env.PUBLIC_GITHUB_OWNER;
const githubRepo = import.meta.env.PUBLIC_GITHUB_REPO;

const storage =
  githubOwner && githubRepo
    ? ({
        kind: 'github',
        repo: {
          owner: githubOwner,
          name: githubRepo,
        },
      } as const)
    : ({
        kind: 'local',
      } as const);

export default config({
  storage,
  ui: {
    brand: {
      name: 'Dusk Ink Reads',
    },
  },
  collections: {
    stories: collection({
      label: 'Stories',
      slugField: 'title',
      path: 'src/content/stories/*',
      format: { data: 'json' },
      schema: {
        title: fields.slug({ name: { label: 'Story Title' } }),
        genre: fields.select({
          label: 'Genre',
          options: [
            { label: 'Rebirth', value: 'Rebirth' },
            { label: 'Sad Romance', value: 'Sad Romance' },
            { label: 'Xianxia', value: 'Xianxia' },
            { label: 'Historical', value: 'Historical' },
          ],
          defaultValue: 'Sad Romance',
        }),
        status: fields.select({
          label: 'Status',
          options: [
            { label: 'Complete', value: 'Complete' },
            { label: 'Ongoing', value: 'Ongoing' },
          ],
          defaultValue: 'Complete',
        }),
        setting: fields.text({ label: 'Setting (e.g., Chengdu · Yulin Alley)' }),
        trope: fields.text({ label: 'Trope Tags (e.g., Second Chance · Warmer Route)' }),
        hook: fields.text({ label: 'Short Hook (for cards & hero)', multiline: true }),
        synopsis: fields.text({ label: 'Full Synopsis', multiline: true }),
        cover: fields.text({
          label: 'Cover Image Path (in public/covers/)',
          defaultValue: '/covers/second-spring-noodle-shop.jpg',
        }),
        featured: fields.checkbox({ label: 'Feature on Homepage Hero', defaultValue: false }),
        order: fields.integer({ label: 'Display Order', defaultValue: 10 }),
      },
    }),

    chapters: collection({
      label: 'Chapters',
      slugField: 'title',
      path: 'src/content/chapters/*',
      format: { contentField: 'body' },
      entryLayout: 'content',
      schema: {
        title: fields.slug({ name: { label: 'Chapter Title' } }),
        storySlug: fields.text({
          label: 'Story Slug (must match story filename, e.g. second-spring-noodle-shop)',
        }),
        chapterNumber: fields.integer({ label: 'Chapter Number', defaultValue: 1 }),
        readingMinutes: fields.integer({ label: 'Estimated Reading Minutes', defaultValue: 4 }),
        publishedDate: fields.text({
          label: 'Published Date (YYYY-MM-DD)',
          defaultValue: '2026-12-13',
        }),
        body: fields.markdown({
          label: 'Chapter Content',
        }),
      },
    }),
  },
});
