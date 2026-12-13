# Packages

Shared packages with one clear owner and purpose. `core/` contains pure rules, `egress/` owns all outbound requests, and `judgment/` will own Jev and its typed evaluation interface. Apps consume package APIs; do not create global helper or utility packages.
