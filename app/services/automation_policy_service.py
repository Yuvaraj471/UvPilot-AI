ACTION_POLICIES = {
    "send_notification": {
        "risk_level": "high",
        "requires_approval": True,
    },
    "read_business_data": {
        "risk_level": "low",
        "requires_approval": False,
    },
}


def get_automation_action_policy(workflow_config: dict) -> dict:
    """Return the trusted server-side policy for a workflow action."""

    if not isinstance(workflow_config, dict):
        raise ValueError("Workflow configuration must be a dictionary.")

    action = workflow_config.get("action")

    if not isinstance(action, str) or not action.strip():
        raise ValueError("A valid workflow action is required.")

    policy = ACTION_POLICIES.get(action.strip())

    if policy is None:
        raise ValueError(f"Unsupported automation action: {action}")

    return policy.copy()
