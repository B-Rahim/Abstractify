# Modules and library kinds are project-wide; there are no import statements

PlantUML and Structurizr use textual `!include`, which is fragile and order-dependent. D2 uses explicit imports, which agents often forget or break. LikeC4 merges every file into one global model, so there's nothing to maintain but all names share one space. We chose a hybrid:

- module definitions and library kinds are visible across the whole project, like types in a programming language, and duplicate names are errors;
- elements stay local to their file and container.

Agents never manage import lines, and element names don't collide across files.
