import { emptyResume } from '../../shared/resume/document'
import type { ResumeDraft } from '../../shared/types/resume'

export const templateSample: ResumeDraft = {
  ...emptyResume,
  name: 'Jordan Mehta',
  headline: 'Product Designer',
  contact: 'Pune, India\njordan@example.test\nportfolio.example.test',
  summary: 'Product designer with five years of experience simplifying service workflows. Works with research and engineering teams to turn findings into accessible products.',
  experience: [
    { title: 'Senior Product Designer', organization: 'Terrace Studio', dates: '2023 - Present',
      details: 'Designed a self-service account flow that reduced support requests by 24%.\nCoordinated research and testing with three product teams.' },
    { title: 'Product Designer', organization: 'Harbor Works', dates: '2020 - 2023',
      details: 'Built shared interface patterns used in two customer portals.\nRan usability sessions and translated findings into design revisions.' },
  ],
  education: [{ title: 'Bachelor of Design', organization: 'School of Design', dates: '2016 - 2020',
    details: 'Concentration in interaction design and user research.' }],
  projects: [
    { title: 'Library Access', organization: 'Community project', dates: '2025', details: 'Prototyped a mobile booking flow and tested it with library visitors.' },
    { title: 'Pattern Library', organization: 'Internal design system', dates: '2024', details: 'Documented keyboard interaction and layout guidelines for common components.' },
  ],
  skills: 'User research · Prototyping · Figma · Interaction design · Accessibility',
  additional: 'Languages: English and Hindi\nVolunteer mentor for early-career designers',
}
