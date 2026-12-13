import { defineCollection, z } from 'astro:content';

const stories = defineCollection({
  type: 'data',
  schema: z.object({
    title: z.string(),
    genre: z.enum(['Rebirth', 'Sad Romance', 'Xianxia', 'Historical']),
    status: z.enum(['Complete', 'Ongoing']).default('Complete'),
    setting: z.string(),
    trope: z.string(),
    hook: z.string(),
    synopsis: z.string(),
    cover: z.string(),
    featured: z.boolean().default(false),
    order: z.number().default(10),
  }),
});

const chapters = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    storySlug: z.string(),
    chapterNumber: z.number(),
    readingMinutes: z.number().default(4),
    publishedDate: z.string().optional(),
  }),
});

export const collections = { stories, chapters };
