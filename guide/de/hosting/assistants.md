# Boards von KI-Assistenten

Dein Server kann KI-Assistenten Boards vorbereiten lassen: Die Leute bitten ihren Assistenten um ein Board und bekommen einen Link, der es in Tafel öffnet. Wie das für sie aussieht, steht unter [Mit einem KI-Assistenten](/de/build/with-an-assistant). Assistenten verbinden sich über MCP, das Model Context Protocol, das Claude, ChatGPT und viele andere unterstützen.

Das ist ausgeschaltet, bis du es einschaltest. Tafel selbst ruft keinen KI-Dienst auf, und du musst nichts zusätzlich installieren.

## Einschalten

Setze `MCP_ADDRESS` in `/etc/tafel.env` auf die Adresse, unter der die Leute Tafel öffnen, und starte das Relay neu:

```sh
MCP_ADDRESS=https://example.com/tafel/
```

Assistenten verbinden sich dann mit `https://example.com/tafel/mcp`. Ein Reverse Proxy, der schon alles unter `/tafel/` an das Relay weitergibt, braucht keine Änderung.

- Die Adresse muss vollständig sein, sonst startet das Relay nicht. Die Links, die Assistenten ausgeben, beginnen mit ihr.
- Nimm eine Adresse mit `https://`. Browser öffnen diese Boards nur über HTTPS, genau wie geteilte.
- Das Relay beantwortet nur Anfragen für diesen Host. Antwortet `/mcp` mit 403, gibt der Proxy die Zeile `Host` nicht weiter; siehe [Hinter nginx](./nginx).

Zum Ausprobieren verbinde einen Assistenten und bitte ihn um ein kleines Board.

## Wer es nutzen kann

Alle, die den Server erreichen, ohne Anmeldung. Für einen Entwurf braucht es kein Token; **Teilen** fragt weiterhin danach, wenn du eines gesetzt hast.

- Assistenten im Browser, etwa Claude und ChatGPT, verbinden sich von den Rechnern ihres Anbieters aus. Für sie muss dein Server aus dem Internet erreichbar sein.
- Assistenten auf dem eigenen Computer, etwa Claude Code, verbinden sich von dort aus. Sie erreichen auch einen Server in eurem Firmennetz.

Schützt ein Passwort oder Single Sign-on den Server, lies [Den Zugang beschränken](./restrict-access).

## Was gespeichert wird

Jedes Board, das ein Assistent vorbereitet, ist ein Entwurf: eine verschlüsselte Datei in `DATA_DIR/drafts/`. Der Schlüssel steht nur im Link. Das Relay löscht einen Entwurf 24 Stunden nach der letzten Änderung, und zwar sofort und nicht über den Papierkorb.

Während ein Assistent einen Entwurf anlegt, liest oder ändert, hat das Relay dessen Inhalt und Schlüssel im Arbeitsspeicher. Das ist anders als bei geteilten Boards, deren Inhalt und Passwort das Relay nie sieht. Im Protokoll steht, dass ein Entwurf angelegt wurde, aber weder Inhalt noch Kennung oder Schlüssel. Erwähne Entwürfe in deiner Datenschutzerklärung, falls du eine hast.

## Grenzen

Sie gelten für den ganzen Server, da Assistenten die Anfragen vieler Leute von denselben wenigen Adressen schicken:

| | Grenze |
| --- | --- |
| Elemente in einem Entwurf | 1.000 |
| Größe eines Entwurfs | 256 KB |
| Gleichzeitig gespeicherte Entwürfe | 1.000 |
| Neue Entwürfe pro Stunde | 300 |

Ist weniger als `MIN_FREE_BYTES` frei, werden keine Entwürfe gespeichert. Jemand kann diese Grenzen absichtlich ausschöpfen. Das verhindert eine Zeit lang neue Entwürfe, betrifft aber nie die Boards der Leute.

## Ausschalten

Entferne `MCP_ADDRESS` und starte das Relay neu. Beim Start löscht es alle Entwürfe, und `/mcp` gibt es nicht mehr. Boards, die Leute geöffnet oder geteilt haben, bleiben, wie sie sind.
