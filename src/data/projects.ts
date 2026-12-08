/**
 * Projects — PLACEHOLDER content. Replace titles, copy, links and images with real work.
 * Each project gets its own page at /projects/<slug>/.
 */
const un = (id: string, w = 1600) =>
  `https://images.unsplash.com/photo-${id}?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=${w}`;

export interface Project {
  slug: string;
  title: string;
  year: string;
  cover: string;
  tags: string[];
  statement: string;
  body: string;
  role: string;
  services: string;
  live?: { label: string; href: string };
  gallery: [string, string, string, string]; // main, detail, detail, wide
}

const gallery: Project['gallery'] = [
  un('1626065832013-0ccb7cd21e7b'),
  un('1625708974337-fb8fe9af5711', 900),
  un('1776775108408-8180a9f2a6d0', 900),
  un('1761746395536-00d334eba480'),
];
const body =
  'Placeholder copy: describe the brief, the problem and how you approached it. Two or three sentences about the structure, the visual direction and the interactions you designed and built.';

export const projects: Project[] = [
  {
    slug: 'lumen-studio', title: 'Lumen Studio', year: '2025', cover: un('1524190764808-ec02814a854e'),
    tags: ['Website', 'UI/UX', 'Development'],
    statement: 'A calm, light-filled website for an architecture studio — built so the buildings do the talking.',
    body, role: 'Design & development', services: 'Website, UI/UX',
    live: { label: 'lumenstudio.com', href: '#' }, gallery,
  },
  {
    slug: 'pulse-banking', title: 'Pulse Banking', year: '2025', cover: un('1609921141835-710b7fa6e438'),
    tags: ['Product UI', 'Mobile'],
    statement: 'A banking app that makes everyday money feel simple, with the important numbers always one glance away.',
    body, role: 'Product design', services: 'Mobile app, UI/UX', gallery,
  },
  {
    slug: 'northwind', title: 'Northwind', year: '2024', cover: un('1649451844952-5a6a1b221f7a'),
    tags: ['Design system', 'UI/UX'],
    statement: 'A design system that keeps a growing product consistent — tokens, components and docs in one place.',
    body, role: 'Design systems', services: 'Design system, Documentation', gallery,
  },
  {
    slug: 'atlas-travel', title: 'Atlas Travel', year: '2024', cover: un('1709721821603-8f0f11ce3e0d'),
    tags: ['Website', 'UI/UX'],
    statement: 'A travel booking site that turns planning a trip into browsing places you actually want to go.',
    body, role: 'Design & development', services: 'Website, UI/UX', gallery,
  },
  {
    slug: 'kite-analytics', title: 'Kite Analytics', year: '2024', cover: un('1788610830616-d536bc462af9'),
    tags: ['Dashboard', 'Product UI'],
    statement: 'An analytics dashboard that puts the one number that matters first and the detail one click away.',
    body, role: 'Product design', services: 'Dashboard, UI/UX', gallery,
  },
  {
    slug: 'grain-and-co', title: 'Grain & Co.', year: '2023', cover: un('1648187958671-f8dc71c4104c'),
    tags: ['E-commerce', 'Website'],
    statement: 'An online shop for a small coffee roaster, with the warmth of their shop and a checkout that gets out of the way.',
    body, role: 'Design & development', services: 'E-commerce, Website', gallery,
  },
];
