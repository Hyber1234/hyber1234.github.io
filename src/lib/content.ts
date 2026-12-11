import siteJson from '../content/site.json';
import projectsJson from '../content/projects.json';
import labJson from '../content/lab.json';
import type { Lab, Project, Site } from './types';

export const site = siteJson as unknown as Site;
export const allProjects = projectsJson as unknown as Project[];
export const lab = labJson as unknown as Lab;

/** published projects in the order chosen in the CMS (manual, or newest first) */
export function publishedProjects(list: Project[] = allProjects, s: Site = site): Project[] {
  const pub = list.filter((p) => p.status === 'published');
  if (s.projectsPage.order === 'newest') return [...pub].sort((a, b) => b.year.localeCompare(a.year) || a.title.localeCompare(b.title));
  return pub;
}
