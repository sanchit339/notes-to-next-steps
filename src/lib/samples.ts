export const SAMPLES = [
  {
    id: "jobs",
    label: "Job-hunt brain dump",
    text: `Job hunt brain dump (this week)
- apply to 3 Java / Spring Boot roles in Pune by Friday
- update resume with the voice bot project, urgent
- need to follow up with the recruiter tomorrow
- practice Apache Camel routes before the interview on Monday
- maybe write a blog post about it someday
Remember to pay the electricity bill today.
Email Priya about the referral before the weekend.
We talked about salary expectations but nothing is decided.`,
  },
  {
    id: "meeting",
    label: "Meeting notes",
    text: `Weekly sync, Thursday
Attendees: Asha, Rohan, Meera
- Asha to send the revised invoice by 20 Dec
- Rohan needs to fix the login bug before Monday, it blocks the release
- Book the room for the demo next week
- Meera will review the pull request tomorrow
Budget was discussed. Marketing wants more.
Action: update the project wiki
Also remind everyone about the offsite form, deadline Friday`,
  },
  {
    id: "mess",
    label: "To-do mess",
    text: `buy milk eggs bread
dentist appt?? call to reschedule asap
do laundry tonight
finish the quarterly report by end of week
look into a new laptop maybe
renew car insurance next month
pay the credit card bill on 28 Dec`,
  },
];

export const BAD_INPUTS = {
  garbage: "@@## $$ %%^^ &&** ((( ))) ///// ??? !!! ~~~~ ====",
  tooLong: "Call the plumber about the leak. ".repeat(700),
};
