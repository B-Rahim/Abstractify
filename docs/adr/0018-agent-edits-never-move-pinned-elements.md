# Agent edits never move elements a human positioned

Agents edit the DSL without knowing where things sit on screen. Re-running full auto-layout after each agent change, as D2 and Mermaid do, would destroy hand-made arrangements. So elements a human positioned are pinned and never move automatically. New elements are auto-placed near the elements they connect to, and removed elements' entries are pruned from the layout sidecar. Only an explicit Re-layout command moves pinned elements.
