<script setup>
import { withBase } from 'vitepress'
</script>

# Examples

These diagrams were built in Tafel, with the tools described in this guide. Download a board and import it with **Boards** › **Import board…** to see how it is made: select things, look at their settings, and change them.

The boards are well-known diagrams, each with its source on the board.

## Processes and protocols

### BPMN pizza collaboration

![BPMN pizza collaboration diagram](/showcase/07-bpmn-pizza.jpg)

Pools and lanes are frames, inside each other. Gateways are diamonds, events are small ellipses. Message flows cross from one pool to the other.

<a :href="withBase('/boards/07-bpmn-pizza.tafel.json')" download>Download the board</a>

### TCP connection states

![TCP connection state machine](/showcase/01-tcp-state-machine.jpg)

States are ellipses, joined by rounded arrows with labels of several lines. Where two states talk both ways, the two arrows run side by side.

<a :href="withBase('/boards/01-tcp-state-machine.tafel.json')" download>Download the board</a>

### OAuth 2.0 authorization code

![OAuth 2.0 authorization code sequence diagram](/showcase/05-oauth2-auth-code.jpg)

A sequence diagram: the lifelines are thin rectangles, the messages straight arrows with long labels.

<a :href="withBase('/boards/05-oauth2-auth-code.tafel.json')" download>Download the board</a>

### TLS 1.3 handshake

![TLS 1.3 handshake](/showcase/06-tls13-handshake.jpg)

The handshake as a sequence diagram, next to the original ASCII drawing from the standard, set in **Mono** so its columns line up.

<a :href="withBase('/boards/06-tls13-handshake.tafel.json')" download>Download the board</a>

### git-flow

![git-flow branching model](/showcase/09-git-flow.jpg)

One frame per branch as a lane, commits as small circles, merges as arrows across the lanes.

<a :href="withBase('/boards/09-git-flow.tafel.json')" download>Download the board</a>

## Structures

### Kubernetes components

![Kubernetes components diagram](/showcase/19-kubernetes-components.jpg)

Frames nested four deep, with arrows that leave one frame and enter another.

<a :href="withBase('/boards/19-kubernetes-components.tafel.json')" download>Download the board</a>

### US government org chart

![US government org chart](/showcase/08-us-government.jpg)

A wide org chart with about 100 boxes, joined by angled arrows.

<a :href="withBase('/boards/08-us-government.tafel.json')" download>Download the board</a>

### Bitcoin whitepaper figures

![Figures from the Bitcoin whitepaper](/showcase/27-bitcoin-whitepaper.jpg)

Shapes inside shapes, and a Merkle tree built from boxes and arrows.

<a :href="withBase('/boards/27-bitcoin-whitepaper.tafel.json')" download>Download the board</a>

## More than boxes and arrows

### Data Science Venn diagram

![Data Science Venn diagram](/showcase/12-data-science-venn.jpg)

See-through circles. Where they overlap, their colors mix.

<a :href="withBase('/boards/12-data-science-venn.tafel.json')" download>Download the board</a>

### Periodic table

![Periodic table of the elements](/showcase/16-periodic-table.jpg)

118 colored cells. Their labels of several lines shrink to fit the cells.

<a :href="withBase('/boards/16-periodic-table.tafel.json')" download>Download the board</a>

### Darwin's "I think"

![Darwin's I think tree of life sketch](/showcase/22-darwin-i-think.jpg)

Darwin's famous sketch of a tree of life, drawn with the pen.

<a :href="withBase('/boards/22-darwin-i-think.tafel.json')" download>Download the board</a>

### UN principal organs

![UN principal organs in six languages](/showcase/25-un-six-languages.jpg)

The organs of the United Nations in its six official languages, with Arabic running right to left next to Chinese and Russian. A note in Hebrew, emoji and accented letters complete it.

<a :href="withBase('/boards/25-un-six-languages.tafel.json')" download>Download the board</a>

