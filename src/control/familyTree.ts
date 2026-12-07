import { t } from '../shared/i18n';
import type { PetProfile } from '../shared/types';

export interface FamilyNode {
  pet: PetProfile;
  children: FamilyNode[];
}

/**
 * Groups the living spiders into family trees by `parentId`. A spider whose mother
 * is no longer in the terrarium becomes a root (its `parentName` still names her).
 * Cycles in corrupt data cannot loop: every pet is placed at most once.
 */
export function buildFamilyForest(pets: readonly PetProfile[]): FamilyNode[] {
  const byId = new Map(pets.map((p) => [p.id, p]));
  const nodes = new Map<string, FamilyNode>(pets.map((p) => [p.id, { pet: p, children: [] }]));
  const roots: FamilyNode[] = [];
  for (const pet of pets) {
    const node = nodes.get(pet.id)!;
    const parent = pet.parentId && pet.parentId !== pet.id && byId.has(pet.parentId) ? nodes.get(pet.parentId) : undefined;
    if (parent && !isDescendant(parent, node)) parent.children.push(node);
    else roots.push(node);
  }
  // Oldest generation first, then by name, so the tree reads top-down.
  const sort = (list: FamilyNode[]) => {
    list.sort((a, b) => a.pet.generation - b.pet.generation || a.pet.name.localeCompare(b.pet.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

function isDescendant(candidate: FamilyNode, of: FamilyNode): boolean {
  return of.children.some((c) => c === candidate || isDescendant(candidate, c));
}

/** Nested <ul> of the forest; textContent only. */
export function renderFamilyForest(container: HTMLElement, forest: readonly FamilyNode[], selectedId: string): void {
  const build = (list: readonly FamilyNode[]): HTMLUListElement => {
    const ul = document.createElement('ul');
    ul.className = 'family-tree';
    for (const node of list) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.className = node.pet.id === selectedId ? 'family-name selected' : 'family-name';
      label.textContent = node.pet.name;
      const meta = document.createElement('span');
      meta.className = 'family-meta';
      const orphanNote =
        !node.pet.parentId && node.pet.parentName ? t('family.mother', { name: node.pet.parentName }) : '';
      meta.textContent = t('family.meta', { gen: node.pet.generation, lvl: node.pet.level }) + orphanNote;
      li.append(label, meta);
      if (node.children.length > 0) li.appendChild(build(node.children));
      ul.appendChild(li);
    }
    return ul;
  };
  container.replaceChildren(build(forest));
}
