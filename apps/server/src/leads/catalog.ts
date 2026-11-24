import type { Lead } from './lead.model.js'

export const published: Lead[] = [
  {
    id: 'manchester-dental',
    name: 'Manchester Dental Practice',
    market: 'Manchester, UK',
    kind: 'Dental clinic',
    address: 'Kings Court, 2–4 Exchange Street',
    phone: '+441618330704',
    email: 'info@manchesterdentalpractice.co.uk',
    signal: 'The appointments page invites patients to call or email to arrange an appointment.',
    source: 'https://manchesterdentalpractice.co.uk/appointments-2/',
    checked: '2026-11-24',
  },
  {
    id: 'city-centre-dental',
    name: 'City Centre Dental & Implant Clinic',
    market: 'Manchester, UK',
    kind: 'Dental clinic',
    address: '31 Booth Street',
    phone: '+441618341643',
    signal: 'The booking page publishes a practice phone number and an appointment form.',
    source: 'https://www.citycentredentist.co.uk/book-an-appointment/',
    checked: '2026-11-24',
  },
  {
    id: 'sydney-cbd-dentistry',
    name: 'Sydney CBD Dentistry',
    market: 'Sydney, AU',
    kind: 'Dental clinic',
    address: 'Suite 302, 70 Pitt Street',
    phone: '+61280901105',
    email: 'info@sydneycbddentistry.com.au',
    signal:
      'The booking page asks patients to call for help with appointment availability and also offers online booking.',
    source: 'https://www.sydneycbddentistry.com.au/book-now/',
    checked: '2026-11-24',
  },
  {
    id: 'cbd-dental',
    name: 'CBD Dental',
    market: 'Sydney, AU',
    kind: 'Dental clinic',
    address: 'Level 2, 74 Castlereagh Street',
    phone: '+61292212453',
    email: 'reception.sydneycbd@nationaldentalcare.com.au',
    signal:
      'The contact page publishes the reception phone and offers online booking and a contact form.',
    source: 'https://www.cbddental.com.au/contact',
    checked: '2026-11-24',
  },
  {
    id: 'ho-dental',
    name: 'Ho Dental Office',
    market: 'Manila, PH',
    kind: 'Dental clinic',
    address: 'Unit 703B, 460 Quintin Paredes Street, Binondo',
    signal:
      'The clinic directs patients to a Google Form or listed messaging channels to request an appointment.',
    source: 'https://hodentaloffice.com/welcome-to-ho-dental-office/contact-me/',
    checked: '2026-11-24',
  },
]
