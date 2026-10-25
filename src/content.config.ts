import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { recommendations } from "./data/recommendations";

const tutorialImage = z.object({
  src: z.string(),
  alt: z.string(),
  caption: z.string(),
});

const visualTutorial = z.object({
  introduction: z.string(),
  palette: z.array(z.object({
    name: z.string(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i, "Use a six-digit hex color"),
    description: z.string(),
  })).min(2).max(5),
  preparation: z.array(z.object({ title: z.string(), description: z.string() })).min(2).max(4),
  steps: z.array(z.object({
    heading: z.string(),
    image: tutorialImage,
    instructions: z.array(z.string()).min(1).max(4),
    technique: z.string().optional(),
    tip: z.string().optional(),
  })).length(6, "A visual tutorial must contain exactly six instructional stages"),
  troubleshooting: z.array(z.object({ problem: z.string(), solution: z.string() })).min(3).max(8),
  variations: z.array(z.object({
    title: z.string(),
    description: z.string(),
    colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i, "Use a six-digit hex color")).min(2).max(4),
  })).min(2).max(3),
});

const guides = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/guides" }),
  schema: z.object({
    title: z.string(),
    description: z.string().min(80).max(180),
    category: z.enum(["basics", "home", "furniture", "canvas", "fun", "supplies", "apply"]),
    topic: z.string().optional(),
    difficulty: z.enum(["Easy", "Moderate"]),
    activeTime: z.string(),
    totalTime: z.string(),
    updated: z.coerce.date(),
    summary: z.string(),
    supplies: z.array(z.string()).min(2),
    related: z.array(z.string()).max(4, "Choose no more than four explicitly curated related guides").refine((ids) => new Set(ids).size === ids.length, "Related guides must not contain duplicates").default([]),
    featured: z.boolean().default(false),
    role: z.enum(["pillar", "standard", "supporting"]).default("standard"),
    ranking: z.number().int().positive().default(999),
    status: z.enum(["published", "draft"]).default("published"),
    isArchived: z.boolean().default(false),
    movement: z.enum(["rising", "stable", "falling"]).default("stable"),
    lastReviewed: z.coerce.date().optional(),
    resourceType: z.enum(["guide", "project", "inspiration", "printable"]).default("guide"),
    articleStyle: z.enum(["standard", "editorial"]).default("standard"),
    takeaways: z.array(z.string()).min(3).max(7).optional(),
    hero: z.object({
      src: z.string(),
      alt: z.string(),
      caption: z.string().optional(),
      attribution: z.string().optional(),
      attributionUrl: z.string().url().optional(),
    }).optional(),
    cardImage: z.object({
      src: z.string(),
      alt: z.string(),
    }).optional(),
    visualTutorial: visualTutorial.optional(),
    noindex: z.boolean().default(false),
    recommendationSlots: z.array(z.string().refine((id) => recommendations.some((item) => item.id === id), "Unknown recommendation ID")).default([]),
  }),
});

export const collections = { guides };
