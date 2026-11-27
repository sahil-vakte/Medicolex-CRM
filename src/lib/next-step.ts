import type { CaseRow } from './cases';
export function solicitorNextStep(c: CaseRow): string {
  switch (c.status) {
    case 'awaiting_allocation': case 'offered': return 'Medicolex is appointing a suitable expert. No action needed.';
    case 'awaiting_booking': return 'We have sent your client a secure link to book their appointment. Please encourage them to book.';
    case 'dna': return 'Your client missed their appointment. We have sent a rebooking link. Please ask them to rebook.';
    case 'booked': return 'Your client is booked. No action needed.';
    case 'attended': case 'drafting': case 'in_qa': case 'awaiting_signature': case 'signed': return 'Your client has been examined. The report is being prepared and checked.';
    case 'invoiced': return 'The report is ready to download. You can raise Part 35 questions or request amendments from the Report tab.';
    case 'post_report': return 'Your question or request is with Medicolex and the expert.';
    case 'closed': return 'This case is complete.';
    case 'on_hold': return `This case is on hold${c.hold_reason ? ': ' + c.hold_reason : ''}. Please contact Medicolex.`;
    case 'cancelled': return 'This case has been cancelled.';
    default: return '';
  }
}
