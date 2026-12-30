# Milepost Map

A full-screen map that moves with you, with the road you are on, next crossroad, last road passed, posted speed limit, and the next guardrail on highways. Covers Colorado.

Separate from [Milepost-app](https://github.com/milepostdev/Milepost-app). It has its own copy of the road engine and data, and only reads the shared guardrail list, never writes to it.

Publishing: GitHub Pages serves the main branch as is. With each change, raise the number in `version.json`, `Version 2` and the `?v=2` marks in `index.html` together so phones load the new copy.

Road data: Colorado Department of Transportation and US Census. Local speed limits © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (Open Database License). Guardrails: Colorado Department of Transportation 2017 inventory (CC BY-SA 4.0).

Not an official source. Not affiliated with or endorsed by any government agency. Posted signs and road conditions always come first. Do not handle your phone while driving. No warranty.
