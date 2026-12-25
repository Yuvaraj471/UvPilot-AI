from langgraph.graph import END, START, StateGraph

from app.graph.handlers import (
    handle_cold_lead,
    handle_hot_lead,
    handle_warm_lead,
)
from app.graph.nodes import classify_lead_node
from app.graph.routing import route_by_priority
from app.graph.state import LeadQualificationState


def build_lead_qualification_graph():
    """Build and compile the lead qualification workflow."""

    graph = StateGraph(LeadQualificationState)

    graph.add_node("classify_lead", classify_lead_node)
    graph.add_node("handle_hot_lead", handle_hot_lead)
    graph.add_node("handle_warm_lead", handle_warm_lead)
    graph.add_node("handle_cold_lead", handle_cold_lead)

    graph.add_edge(START, "classify_lead")

    graph.add_conditional_edges(
        "classify_lead",
        route_by_priority,
        {
            "hot": "handle_hot_lead",
            "warm": "handle_warm_lead",
            "cold": "handle_cold_lead",
        },
    )

    graph.add_edge("handle_hot_lead", END)
    graph.add_edge("handle_warm_lead", END)
    graph.add_edge("handle_cold_lead", END)

    return graph.compile()
