import { supabase } from '@/lib/supabase';
import type { ModuleKey } from './columns';
import type { HeaderMapping } from './engine';

export interface MappingTemplate {
  id: string;
  name: string;
  module: ModuleKey;
  mapping: HeaderMapping;
  created_at: string;
}

export async function fetchTemplates(): Promise<MappingTemplate[]> {
  const { data, error } = await supabase
    .from('import_mapping_templates')
    .select('id, name, module, mapping, created_at')
    .order('created_at', { ascending: false });
  if (error) return [];
  return (data ?? []) as unknown as MappingTemplate[];
}

export async function saveTemplate(name: string, module: ModuleKey, mapping: HeaderMapping): Promise<MappingTemplate | null> {
  const { data, error } = await supabase
    .from('import_mapping_templates')
    .insert({ name, module, mapping })
    .select('id, name, module, mapping, created_at')
    .single();
  if (error) return null;
  return data as unknown as MappingTemplate;
}

export async function deleteTemplate(id: string): Promise<boolean> {
  const { error } = await supabase.from('import_mapping_templates').delete().eq('id', id);
  return !error;
}
