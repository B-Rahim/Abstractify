# Custom attributes live only in a `metadata { }` block

Users and agents need free key/value data (owner, status, version, voltage…), especially when documenting legacy systems. D2 and Mermaid have no such place, so people abuse tooltips and labels. If custom keys sat next to built-in keys, a user's `owner:` would clash the day a built-in `owner` is added. Following Structurizr (`properties`) and LikeC4 (`metadata`), custom keys go in a dedicated `metadata { }` block. Built-in keys stay a small fixed set: `description`, `tech`, `link`, `tooltip`, `collapsed`, `style`, `tags`.
