type Child = Node | string | false | null | undefined;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { dataset?: never } = {}, ...kids: Child[]) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids.filter((k): k is Node | string => !!k));
  return e;
}
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
