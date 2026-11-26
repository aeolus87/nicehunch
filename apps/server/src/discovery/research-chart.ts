import type { DefaultTreeAdapterMap } from 'parse5'

type Node = DefaultTreeAdapterMap['node']
type Person = { name: string; role: string; profile: string }
const attr = (n: Node, key: string) =>
  'attrs' in n ? n.attrs.find((a) => a.name === key)?.value || '' : ''
const label = (n: Node): string =>
  'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(label).join('') : ''

export function researchChartPeople(document: Node) {
  const people = new Map<string, Person>()
  function visit(n: Node, section: string) {
    if (!('childNodes' in n)) return
    if ('tagName' in n && n.tagName === 'section') section = attr(n, 'id')
    const cls = attr(n, 'class').split(/\s+/)
    if (
      (section === 'leadership' && cls.includes('pcard')) ||
      (section === 'org-chart' && cls.includes('og-node'))
    ) {
      let profile = attr(n, 'href'),
        name = '',
        role = ''
      function fields(child: Node) {
        const classes = attr(child, 'class').split(/\s+/)
        if (classes.includes('pcard-name') || classes.includes('og-name'))
          name = label(child).trim()
        if (classes.includes('pcard-title') || classes.includes('og-title'))
          role = label(child).trim()
        if ('tagName' in child && child.tagName === 'a') profile = attr(child, 'href')
        if ('childNodes' in child) child.childNodes.forEach(fields)
      }
      fields(n)
      if (/^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w%-]+\/?$/i.test(profile) && name && role)
        people.set(profile, { name, role, profile })
      return
    }
    for (const child of n.childNodes) visit(child, section)
  }
  visit(document, '')
  return [...people.values()]
}
