# Facilitation vision (design)

Status: built. Guiding (start frame, bring everyone here, hidden frames, layout lock, participants' tools), private writing and the operator's tools (notice, expiry warning, trash, named tokens, admin endpoint, share again) shipped with 1.0.0. The README's opening states the vision in short; this note keeps the reasoning and what was deferred.

## Vision

Tafel is the board you open when a group of people who have never worked together needs to think together for two hours. Nobody signs up, nobody gets lost, and nobody but the group can read what was written.

## Who it is for

Facilitators, trainers, teachers and team leads who run sessions with occasional, non-technical participants.

## Promises

1. **Participants are productive in the first minute.** A link, a password, a name. The board opens where the facilitator wants people to start, with only the tools the current step needs.
2. **The facilitator holds the room.** They can gather everyone to one spot, reveal the board one phase at a time, run a timer and hidden voting, and trust that the prepared layout survives the session.
3. **The board stays a board.** No AI panel, no pop-ups, no task manager. It loads in about a second.
4. **The content belongs to the group.** The server cannot read it. Boards expire by default, and the facilitator leaves with an export.
5. **Nobody can take it away.** Free software, one file or one small server.

## Must not happen

- Accounts, seats, roles or directories.
- The relay learning board content, board names or display names.
- A feature that only works by weakening the CSP, Trusted Types or item validation.
- A control that claims to be a permission when it is only a mode. Everyone with the password holds the key; what moderators switch on is a courtesy the interface keeps, as with hidden votes today.

## Private writing

During a private writing phase, the browsers of participants keep their changes to themselves and send them when the phase ends. Unlike hiding, this is real: until then the notes exist nowhere but in the writer's browser, not even encrypted on the relay. It needs no record of who wrote what.

## Where this comes from

- Mural and Miro admin documentation, reviewed 2026-12-12: nearly all of it assumes accounts and a server that reads boards. What carries over are operator needs: a notice, retention with a warning, an overview, revocable creation rights.
- Facilitator feedback (Miro and Figma forums, Hacker News, facilitator blogs): the repeated wishes Tafel lacks are "bring everyone to me", hide and reveal per phase, a layout lock, a reduced toolbar for participants and a start position.

## Deferred

- **View-only links**: needs the relay to tell writers from readers; a separate design.
- **Reactions and raise hand, operator templates, joining without a local copy, structured logs.**
