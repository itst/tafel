<script setup>
import { withBase } from 'vitepress'
</script>

# Beispiele

Diese Diagramme sind in Tafel entstanden, mit den Werkzeugen aus dieser Anleitung. Lade ein Board herunter und importiere es über **Boards** › **Board importieren…**, um zu sehen, wie es gemacht ist: Wähle Elemente aus, sieh dir ihre Einstellungen an und ändere sie.

Die Boards zeigen bekannte Diagramme, jeweils mit ihrer Quelle auf dem Board. Ihre Texte sind auf Englisch, und die Bilder zeigen die englische Oberfläche.

## Prozesse und Protokolle

### BPMN: Pizzabestellung

![BPMN-Kollaborationsdiagramm einer Pizzabestellung](/showcase/07-bpmn-pizza.jpg)

Pools und Bahnen sind ineinander verschachtelte Rahmen. Gateways sind Rauten, Ereignisse kleine Ellipsen. Nachrichtenflüsse führen von einem Pool zum anderen.

<a :href="withBase('/boards/07-bpmn-pizza.tafel.json')" download>Board herunterladen</a>

### TCP-Verbindungszustände

![Zustandsautomat einer TCP-Verbindung](/showcase/01-tcp-state-machine.jpg)

Die Zustände sind Ellipsen, verbunden durch abgerundete Pfeile mit mehrzeiligen Beschriftungen. Wo zwei Zustände in beide Richtungen verbunden sind, laufen die beiden Pfeile nebeneinander.

<a :href="withBase('/boards/01-tcp-state-machine.tafel.json')" download>Board herunterladen</a>

### OAuth 2.0 Authorization Code

![Sequenzdiagramm des OAuth-2.0-Authorization-Code-Ablaufs](/showcase/05-oauth2-auth-code.jpg)

Ein Sequenzdiagramm: Die Lebenslinien sind schmale Rechtecke, die Nachrichten gerade Pfeile mit langen Beschriftungen.

<a :href="withBase('/boards/05-oauth2-auth-code.tafel.json')" download>Board herunterladen</a>

### TLS-1.3-Handshake

![TLS-1.3-Handshake](/showcase/06-tls13-handshake.jpg)

Der Handshake als Sequenzdiagramm, neben der ASCII-Zeichnung aus dem Standard, in **Mono** gesetzt, damit die Spalten untereinander stehen.

<a :href="withBase('/boards/06-tls13-handshake.tafel.json')" download>Board herunterladen</a>

### git-flow

![Branching-Modell git-flow](/showcase/09-git-flow.jpg)

Ein Rahmen pro Branch als Bahn, Commits als kleine Kreise, Merges als Pfeile zwischen den Bahnen.

<a :href="withBase('/boards/09-git-flow.tafel.json')" download>Board herunterladen</a>

## Strukturen

### Kubernetes-Komponenten

![Diagramm der Kubernetes-Komponenten](/showcase/19-kubernetes-components.jpg)

Rahmen in vier Ebenen verschachtelt, mit Pfeilen, die einen Rahmen verlassen und in einen anderen führen.

<a :href="withBase('/boards/19-kubernetes-components.tafel.json')" download>Board herunterladen</a>

### Organigramm der US-Regierung

![Organigramm der US-Regierung](/showcase/08-us-government.jpg)

Ein breites Organigramm mit etwa 100 Kästen, verbunden durch gewinkelte Pfeile.

<a :href="withBase('/boards/08-us-government.tafel.json')" download>Board herunterladen</a>

### Abbildungen aus dem Bitcoin-Whitepaper

![Abbildungen aus dem Bitcoin-Whitepaper](/showcase/27-bitcoin-whitepaper.jpg)

Formen in Formen und ein Merkle-Baum aus Kästen und Pfeilen.

<a :href="withBase('/boards/27-bitcoin-whitepaper.tafel.json')" download>Board herunterladen</a>

## Mehr als Kästen und Pfeile

### Data-Science-Venn-Diagramm

![Data-Science-Venn-Diagramm](/showcase/12-data-science-venn.jpg)

Durchscheinende Kreise. Wo sie sich überlappen, mischen sich ihre Farben.

<a :href="withBase('/boards/12-data-science-venn.tafel.json')" download>Board herunterladen</a>

### Periodensystem

![Periodensystem der Elemente](/showcase/16-periodic-table.jpg)

118 farbige Zellen. Ihre mehrzeiligen Beschriftungen werden kleiner, bis sie in die Zellen passen.

<a :href="withBase('/boards/16-periodic-table.tafel.json')" download>Board herunterladen</a>

### Darwins „I think“

![Darwins Skizze eines Stammbaums des Lebens](/showcase/22-darwin-i-think.jpg)

Darwins berühmte Skizze eines Stammbaums des Lebens, mit dem Stift gezeichnet.

<a :href="withBase('/boards/22-darwin-i-think.tafel.json')" download>Board herunterladen</a>

### Hauptorgane der Vereinten Nationen

![Hauptorgane der Vereinten Nationen in sechs Sprachen](/showcase/25-un-six-languages.jpg)

Die Organe der Vereinten Nationen in ihren sechs Amtssprachen; Arabisch läuft von rechts nach links, neben Chinesisch und Russisch. Eine Notiz auf Hebräisch, Emoji und Buchstaben mit Akzenten ergänzen das Board.

<a :href="withBase('/boards/25-un-six-languages.tafel.json')" download>Board herunterladen</a>

