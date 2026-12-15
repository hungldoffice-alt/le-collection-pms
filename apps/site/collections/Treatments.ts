import type { CollectionConfig } from 'payload';

/** Liệu trình Le Harmony Spa & Wellness. */
export const Treatments: CollectionConfig = {
  slug: 'treatments',
  admin: { useAsTitle: 'name' },
  access: { read: () => true },
  defaultSort: 'order',
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true },
    { name: 'name', type: 'text', required: true },
    { name: 'minutes', type: 'number', required: true },
    { name: 'summary', type: 'textarea', localized: true },
    { name: 'price', type: 'number' },
    { name: 'order', type: 'number', defaultValue: 0 },
  ],
};
