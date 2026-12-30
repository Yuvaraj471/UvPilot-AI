from app.schemas.automation_action import validate_action_configuration

ACTION_POLICIES = {
    "send_notification": {
        "risk_level": "high",
        "requires_approval": True,
    },
    "qualify_lead_ai": {
        "risk_level": "medium",
        "requires_approval": True,
    },
    "read_business_data": {
        "risk_level": "low",
        "requires_approval": False,
    },
}


def get_automation_action_policy(workflow_config: dict) -> dict:
    """Return the trusted server-side policy for a workflow action."""

    validated_config = validate_action_configuration(workflow_config)
    action = validated_config["action"]

    policy = ACTION_POLICIES.get(action)

    if policy is None:
        raise ValueError(f"Unsupported automation action: {action}")

    return policy.copy()
