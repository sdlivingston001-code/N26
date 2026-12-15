---
title: Conditions
order: 3
---

Minor, persistent effects a model can suffer in addition to its status.

{% assign conditions = site.data.conditions | sort_natural: "title" %}
{% include rules-list.html entries=conditions %}
