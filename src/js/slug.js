// URL slugs for country names, shared by the app router and the static page builder.
//   "Côte d'Ivoire" → "cote-d-ivoire", "Bosnia & Herzegovina" → "bosnia-and-herzegovina"
export const slug = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
