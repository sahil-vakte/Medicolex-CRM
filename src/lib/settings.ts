import { all, get, run } from './db';

export const DEFAULT_SETTINGS: Record<string, string> = {
  company_name: 'Medicolex',
  legal_name: 'ARANATH MEDICOLEGAL LIMITED',
  company_number: '17036313',
  company_address: 'Leicester, United Kingdom',
  support_email: 'cases@medicolex.co.uk',
  support_phone: '0116 000 0000',
  bank_name: 'NatWest',
  bank_account_name: 'ARANATH MEDICOLEGAL LIMITED',
  bank_sort_code: '00-00-00',
  bank_account_number: '00000000',
  vat_enabled: 'true',
  vat_rate: '20',
  vat_number: 'GB000000000',
  standard_booking_weeks: '6',
  urgent_booking_weeks: '2',
  standard_target_appointment_days: '28',
  standard_target_release_days: '42',
  urgent_target_appointment_days: '10',
  urgent_target_release_days: '14',
  offer_expiry_hours: '24',
  magic_link_days: '14',
  patient_change_cutoff_hours: '48',
  booking_reminder_days: '5',
  booking_reminder_max: '3',
  dna_hold_threshold: '2',
  reminder_hours: '72,24',
  chaser_days: '-7,0,7,14,30',
  expiry_alert_days: '30',
  consent_version: '2026.1',
  consent_wording:
    'I agree to be examined by an independent medical expert instructed through Medicolex so that a medico-legal report can be prepared for my legal claim.\n' +
    'I understand that the consultation will be audio recorded, and that the recording will be transcribed by a secure UK-based service.\n' +
    'I understand that secure AI software will help the doctor prepare a first draft of the report, and that the doctor reviews, corrects and signs every part of it.\n' +
    'I agree that photographs of the affected area may be taken where clinically relevant, and kept with my case file.\n' +
    'I agree that the final report will be shared with the solicitor who instructed Medicolex on my behalf.\n' +
    'I understand that my information is kept securely in the UK and handled under UK GDPR, and that I can ask for a copy of it.',
  retention_case_years: '7',
  retention_recording_days: '90',
  sms_sender: 'Medicolex',
  invoice_prefix: 'MLX-INV',
  statement_prefix: 'MLX-DS',
  credit_prefix: 'MLX-CN',
};

export function getSetting(key: string): string {
  const r = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return r?.value ?? DEFAULT_SETTINGS[key] ?? '';
}
export function getNum(key: string): number { return Number(getSetting(key)) || 0; }
export function setSetting(key: string, value: string) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}
export function allSettings(): Record<string, string> {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of all<{ key: string; value: string }>('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
