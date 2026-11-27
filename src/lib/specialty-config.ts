// Specialty configuration types and launch defaults (Shoulder & Elbow, Hand & Wrist).
// Everything here is stored per specialty in the database and editable in Admin > Specialties,
// so new specialties are added through settings, not code.

export type ExamField = {
  key: string;
  label: string;
  type: 'bilateral' | 'bilateral_text' | 'bilateral_select' | 'number' | 'text' | 'textarea' | 'select';
  unit?: string;
  options?: string[];
  required?: boolean;
};
export type ExamSchema = { groups: { title: string; fields: ExamField[] }[] };

export type Question = { key: string; label: string; type: 'text' | 'textarea' | 'select' | 'yesno' | 'scale'; options?: string[]; required?: boolean };
export type QuestionnaireSchema = { sections: { title: string; questions: Question[] }[] };

export type TemplateSection = { key: string; title: string; locked?: boolean; fixed_text?: string; guidance?: string };
export type ReportTemplate = { title: string; sections: TemplateSection[] };

export type QaItem = { key: string; label: string };

export const DECLARATION_TEXT =
  'I understand that my overriding duty is to the court, both in preparing this report and in giving oral evidence. I have complied with that duty and will continue to do so. ' +
  'I am aware of the requirements of Part 35 of the Civil Procedure Rules and its Practice Direction, and the Guidance for the Instruction of Experts in Civil Claims. ' +
  'I have set out in my report what I understand from those instructing me to be the questions in respect of which my opinion as an expert is required. ' +
  'I have done my best, in preparing this report, to be accurate and complete. I have mentioned all matters which I regard as relevant to the opinions I have expressed. ' +
  'I have drawn attention to all matters of which I am aware which might adversely affect my opinion. Where I have relied on the information of others I have identified the source. ' +
  'I have not included anything in this report which has been suggested to me by anyone, including the lawyers instructing me, without forming my own independent view of the matter. ' +
  'I confirm that I have no conflict of interest of any kind, other than any which I have already set out in this report.';

export const STATEMENT_OF_TRUTH =
  'I confirm that I have made clear which facts and matters referred to in this report are within my own knowledge and which are not. Those that are within my own knowledge I confirm to be true. ' +
  'The opinions I have expressed represent my true and complete professional opinions on the matters to which they refer. ' +
  'I understand that proceedings for contempt of court may be brought against anyone who makes, or causes to be made, a false statement in a document verified by a statement of truth without an honest belief in its truth.';

const commonSections = (region: string): TemplateSection[] => [
  { key: 'introduction', title: 'Introduction and instructions', guidance: 'Who instructed the expert, the questions asked, date and place of examination, who was present.' },
  { key: 'expert', title: 'Expert details and qualifications', guidance: 'Name, qualifications, GMC number, relevant experience.' },
  { key: 'documents', title: 'Documents reviewed', guidance: 'List every document reviewed with its source and pages.' },
  { key: 'incident', title: 'History of the incident', guidance: 'Claimant account of the incident and mechanism of injury.' },
  { key: 'treatment', title: 'Treatment received', guidance: 'Treatment to date from records and claimant account.' },
  { key: 'symptoms', title: `Present ${region} symptoms`, guidance: 'Current symptoms, frequency and severity.' },
  { key: 'impact', title: 'Effect on daily life and work', guidance: 'Work, domestic tasks, sleep, hobbies, care and assistance.' },
  { key: 'pmh', title: 'Past medical history', guidance: 'Relevant past history, previous injuries to the same area.' },
  { key: 'records', title: 'Review of medical records', guidance: 'Relevant entries with dates and page references.' },
  { key: 'examination', title: 'Examination findings', guidance: 'Objective findings, with measurements compared side to side.' },
  { key: 'diagnosis', title: 'Diagnosis', guidance: 'Diagnosis on the balance of probabilities.' },
  { key: 'causation', title: 'Causation', guidance: 'Whether the injuries were caused by the index incident, with reasons.' },
  { key: 'prognosis', title: 'Prognosis', guidance: 'Expected recovery, residual symptoms, risk of future problems.' },
  { key: 'recommendations', title: 'Recommendations', guidance: 'Further treatment, investigations, therapy and costs where relevant.' },
  { key: 'other_experts', title: 'Need for other expert evidence', guidance: 'Whether evidence from another discipline is needed.' },
  { key: 'summary', title: 'Summary of opinion', guidance: 'Short summary of the key opinions.' },
  { key: 'declaration', title: "Expert's declaration", locked: true, fixed_text: DECLARATION_TEXT },
  { key: 'truth', title: 'Statement of truth', locked: true, fixed_text: STATEMENT_OF_TRUTH },
];

export const SE_TEMPLATE: ReportTemplate = { title: 'Medico-legal report: Shoulder & Elbow', sections: commonSections('shoulder and elbow') };
export const HW_TEMPLATE: ReportTemplate = { title: 'Medico-legal report: Hand & Wrist', sections: commonSections('hand and wrist') };

export const SE_EXAM: ExamSchema = {
  groups: [
    { title: 'Inspection', fields: [
      { key: 'inspection', label: 'Inspection (wasting, deformity, swelling)', type: 'bilateral_text' },
      { key: 'scars', label: 'Scars (site, length in cm)', type: 'bilateral_text' },
    ] },
    { title: 'Shoulder range of movement', fields: [
      { key: 'sh_flexion', label: 'Forward flexion', type: 'bilateral', unit: '°', required: true },
      { key: 'sh_abduction', label: 'Abduction', type: 'bilateral', unit: '°', required: true },
      { key: 'sh_ext_rot', label: 'External rotation', type: 'bilateral', unit: '°', required: true },
      { key: 'sh_int_rot', label: 'Internal rotation (vertebral level)', type: 'bilateral_text', required: true },
    ] },
    { title: 'Elbow range of movement', fields: [
      { key: 'el_flex', label: 'Elbow flexion', type: 'bilateral', unit: '°' },
      { key: 'el_ext', label: 'Elbow extension (deficit)', type: 'bilateral', unit: '°' },
      { key: 'el_pron', label: 'Pronation', type: 'bilateral', unit: '°' },
      { key: 'el_sup', label: 'Supination', type: 'bilateral', unit: '°' },
    ] },
    { title: 'Strength and special tests', fields: [
      { key: 'power', label: 'Power (MRC grade 0–5)', type: 'bilateral_select', options: ['0', '1', '2', '3', '4-', '4', '4+', '5'] },
      { key: 'impingement', label: 'Impingement tests (Neer, Hawkins)', type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'cuff', label: 'Rotator cuff tests (Jobe, lift-off, belly press)', type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'instability', label: 'Instability (apprehension, relocation)', type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'elbow_tests', label: 'Elbow tests (lateral / medial epicondyle tenderness, resisted extension)', type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'neuro', label: 'Neurological examination', type: 'text' },
    ] },
  ],
};

export const HW_EXAM: ExamSchema = {
  groups: [
    { title: 'Inspection', fields: [
      { key: 'inspection', label: 'Inspection (swelling, deformity, wasting)', type: 'bilateral_text' },
      { key: 'scars', label: 'Scars (site, length in cm)', type: 'bilateral_text' },
      { key: 'hand_diagram', label: 'Area affected (hand diagram notes: digits / zones)', type: 'bilateral_text' },
    ] },
    { title: 'Wrist range of movement', fields: [
      { key: 'wr_ext', label: 'Wrist extension', type: 'bilateral', unit: '°', required: true },
      { key: 'wr_flex', label: 'Wrist flexion', type: 'bilateral', unit: '°', required: true },
      { key: 'wr_rad', label: 'Radial deviation', type: 'bilateral', unit: '°' },
      { key: 'wr_uln', label: 'Ulnar deviation', type: 'bilateral', unit: '°' },
      { key: 'wr_pron', label: 'Pronation', type: 'bilateral', unit: '°' },
      { key: 'wr_sup', label: 'Supination', type: 'bilateral', unit: '°' },
    ] },
    { title: 'Finger range of movement (active, MCP / PIP / DIP)', fields: [
      { key: 'thumb', label: 'Thumb (MCP / IP, opposition)', type: 'bilateral_text' },
      { key: 'index', label: 'Index finger', type: 'bilateral_text' },
      { key: 'middle', label: 'Middle finger', type: 'bilateral_text' },
      { key: 'ring', label: 'Ring finger', type: 'bilateral_text' },
      { key: 'little', label: 'Little finger', type: 'bilateral_text' },
    ] },
    { title: 'Strength', fields: [
      { key: 'grip', label: 'Grip strength (mean of 3, dynamometer position 2)', type: 'bilateral', unit: 'kg', required: true },
      { key: 'key_pinch', label: 'Key pinch strength', type: 'bilateral', unit: 'kg', required: true },
      { key: 'tip_pinch', label: 'Tip pinch strength', type: 'bilateral', unit: 'kg' },
    ] },
    { title: 'Sensation and special tests', fields: [
      { key: 'two_point', label: 'Static two-point discrimination', type: 'bilateral', unit: 'mm' },
      { key: 'sensation', label: 'Sensation (light touch, distribution)', type: 'bilateral_text' },
      { key: 'tinel', label: "Tinel's test (carpal tunnel)", type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'phalen', label: "Phalen's test", type: 'bilateral_select', options: ['Negative', 'Positive', 'Not tested'] },
      { key: 'tendons', label: 'Tendon function (FDS / FDP / extensors)', type: 'bilateral_text' },
      { key: 'stability', label: 'Ligament stability (scapholunate, DRUJ, collateral)', type: 'bilateral_text' },
    ] },
  ],
};

export const COMMON_QUESTIONNAIRE: QuestionnaireSchema = {
  sections: [
    { title: 'About you', questions: [
      { key: 'occupation', label: 'What is your occupation?', type: 'text', required: true },
      { key: 'dominance', label: 'Which is your dominant hand?', type: 'select', options: ['Right', 'Left', 'Both'], required: true },
      { key: 'time_off', label: 'How much time did you take off work because of the injury?', type: 'text' },
    ] },
    { title: 'Treatment and history', questions: [
      { key: 'treatment', label: 'What treatment have you had so far (GP, hospital, physiotherapy, injections, surgery)?', type: 'textarea', required: true },
      { key: 'pmh', label: 'Any previous injuries or problems with the same area, or other medical conditions?', type: 'textarea' },
      { key: 'medication', label: 'What medication do you take?', type: 'textarea' },
    ] },
    { title: 'Effect on daily life', questions: [
      { key: 'pain_now', label: 'Pain level now (0 = none, 10 = worst)', type: 'scale', required: true },
      { key: 'daily_life', label: 'How has the injury affected daily life (housework, driving, hobbies, sleep)?', type: 'textarea', required: true },
      { key: 'help', label: 'Have you needed help from family or friends? Roughly how many hours a week?', type: 'textarea' },
    ] },
  ],
};

export const SE_QUESTIONNAIRE: QuestionnaireSchema = {
  sections: [
    { title: 'Shoulder and elbow', questions: [
      { key: 'se_overhead', label: 'Do you have pain lifting or reaching overhead?', type: 'yesno', required: true },
      { key: 'se_night', label: 'Do you have pain at night? Can you lie on the affected side?', type: 'textarea' },
      { key: 'se_dress', label: 'Can you dress yourself and wash your hair without difficulty?', type: 'textarea' },
      { key: 'se_carry', label: 'Do you have difficulty carrying shopping or lifting objects?', type: 'yesno' },
    ] },
  ],
};

export const HW_QUESTIONNAIRE: QuestionnaireSchema = {
  sections: [
    { title: 'Hand and wrist', questions: [
      { key: 'hw_grip', label: 'Do you have difficulty gripping or pinching (jars, keys, cups)?', type: 'yesno', required: true },
      { key: 'hw_numb', label: 'Do you have numbness or tingling? Which fingers?', type: 'textarea' },
      { key: 'hw_cold', label: 'Is the hand sensitive to cold?', type: 'yesno' },
      { key: 'hw_write', label: 'Do you have difficulty writing or typing?', type: 'yesno' },
      { key: 'hw_fine', label: 'Do you have difficulty with fine tasks such as buttons, zips or coins?', type: 'textarea' },
    ] },
  ],
};

export const COMMON_QA: QaItem[] = [
  { key: 'questions_answered', label: 'Every question in the letter of instruction is answered' },
  { key: 'declaration', label: 'Part 35 declaration and statement of truth present and unaltered' },
  { key: 'claimant_details', label: 'Claimant details (name, date of birth, references) correct' },
  { key: 'records_listed', label: 'All records reviewed and listed with sources' },
  { key: 'prognosis', label: 'Prognosis clearly stated with timescales' },
  { key: 'no_ai_placeholders', label: 'No unresolved "[Doctor to confirm]" placeholders remain' },
];
export const SE_QA: QaItem[] = [{ key: 'rom_both', label: 'Range of movement recorded for both sides' }];
export const HW_QA: QaItem[] = [
  { key: 'grip_pinch_both', label: 'Grip and pinch strength recorded for both sides' },
  { key: 'dominance_stated', label: 'Hand dominance stated' },
];
