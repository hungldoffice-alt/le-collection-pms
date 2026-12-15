import type { CollectionConfig } from 'payload';
import { approverWrite } from './workflow';

/** Hạng phòng / lều / biệt thự của từng cơ sở. */
export const RoomTypes: CollectionConfig = {
  slug: 'room-types',
  labels: { singular: 'Hạng phòng', plural: 'Hạng phòng' },
  admin: { group: 'Cơ sở và dịch vụ', useAsTitle: 'name', defaultColumns: ['name', 'property', 'order'] },
  access: { read: () => true, create: approverWrite, update: approverWrite, delete: approverWrite },
  defaultSort: 'order',
  fields: [
    { name: 'property', label: 'Cơ sở', type: 'relationship', relationTo: 'properties', required: true },
    { name: 'slug', label: 'Đường dẫn', type: 'text', required: true },
    { name: 'name', label: 'Tên hạng phòng', type: 'text', localized: true, required: true },
    { name: 'summary', label: 'Mô tả', type: 'textarea', localized: true },
    { name: 'maxGuests', label: 'Số khách tối đa', type: 'number' },
    { name: 'sizeM2', label: 'Diện tích (m²)', type: 'number' },
    { name: 'beds', label: 'Giường', type: 'text', localized: true },
    { name: 'amenities', label: 'Tiện nghi', type: 'array', fields: [{ name: 'text', label: 'Tiện nghi', type: 'text', localized: true }] },
    { name: 'image', label: 'Ảnh', type: 'upload', relationTo: 'media' },
    { name: 'imagePath', label: 'Đường dẫn ảnh tạm', type: 'text' },
    { name: 'priceFrom', label: 'Giá từ (VND)', type: 'number' },
    { name: 'order', label: 'Thứ tự', type: 'number', defaultValue: 0 },
  ],
};
