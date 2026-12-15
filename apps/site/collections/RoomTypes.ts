import type { CollectionConfig } from 'payload';

/** Hạng phòng / lều / biệt thự của từng cơ sở. */
export const RoomTypes: CollectionConfig = {
  slug: 'room-types',
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'property', 'order'] },
  access: { read: () => true },
  defaultSort: 'order',
  fields: [
    { name: 'property', type: 'relationship', relationTo: 'properties', required: true },
    { name: 'slug', type: 'text', required: true },
    { name: 'name', type: 'text', localized: true, required: true },
    { name: 'summary', type: 'textarea', localized: true },
    { name: 'maxGuests', type: 'number' },
    { name: 'sizeM2', type: 'number' },
    { name: 'beds', type: 'text', localized: true },
    { name: 'amenities', type: 'array', fields: [{ name: 'text', type: 'text', localized: true }] },
    { name: 'image', type: 'upload', relationTo: 'media' },
    { name: 'imagePath', type: 'text' },
    { name: 'priceFrom', type: 'number' },
    { name: 'order', type: 'number', defaultValue: 0 },
  ],
};
