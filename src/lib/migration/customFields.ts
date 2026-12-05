import { supabase } from '@/lib/supabase';

export type CustomFieldModule = 'customer' | 'policy' | 'vehicle' | 'claim';
export type CustomFieldType = 'text' | 'number' | 'decimal' | 'date' | 'boolean' | 'dropdown';

export interface CustomFieldDef {
  id: string;
  module: CustomFieldModule;
  name: string;
  field_type: CustomFieldType;
  options: string[];
}

// jsonb column that stores values per CRM table
export const CUSTOM_FIELD_STORAGE: Record<CustomFieldModule, string> = {
  customer: 'custom_fields',
  policy: 'details',
  vehicle: 'custom_fields',
  claim: 'custom_fields',
};

export async function fetchCustomFields(): Promise<CustomFieldDef[]> {
  const { data, error } = await supabase
    .from('custom_fields')
    .select('id, module, name, field_type, options')
    .order('name');
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r['id'] as string,
    module: r['module'] as CustomFieldModule,
    name: r['name'] as string,
    field_type: r['field_type'] as CustomFieldType,
    options: ((r['options'] as unknown[]) ?? []).map(String),
  }));
}

export async function createCustomField(
  module: CustomFieldModule,
  name: string,
  fieldType: CustomFieldType,
  options: string[],
): Promise<{ field: CustomFieldDef | null; error: string | null }> {
  const { data, error } = await supabase
    .from('custom_fields')
    .insert({ module, name, field_type: fieldType, options })
    .select('id, module, name, field_type, options')
    .single();
  if (error) {
    const duplicate = error.code === '23505';
    return { field: null, error: duplicate ? `A custom field named "${name}" already exists for this module.` : error.message };
  }
  return {
    field: {
      id: data['id'],
      module: data['module'],
      name: data['name'],
      field_type: data['field_type'],
      options: ((data['options'] as unknown[]) ?? []).map(String),
    },
    error: null,
  };
}

// map an unmapped excel header to a new-or-existing custom field
export async function resolveCustomFieldMapping(
  excelHeader: string,
  module: CustomFieldModule,
  fieldType: CustomFieldType,
  options: string[],
): Promise<{ mappingValue: string; error: string | null }> {
  const existing = await fetchCustomFields();
  const match = existing.find((f) => f.module === module && f.name.toLowerCase() === excelHeader.trim().toLowerCase());
  if (match) {
    return { mappingValue: `_custom:${match.name}`, error: null };
  }
  const { field, error } = await createCustomField(module, excelHeader.trim(), fieldType, options);
  if (error || !field) return { mappingValue: '', error: error ?? 'Unknown error' };
  return { mappingValue: `_custom:${field.name}`, error: null };
}
