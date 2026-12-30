// The options of a decision as buttons, and a field for a person's own words: shared by the board's decision card and
// the request's form (the card under the agent's call and the Inbox).

import { Button, Input } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { DecisionOption } from "./model.ts";
import styles from "./tracker-view.module.css";

export type Choosable = {
	readonly options: readonly DecisionOption[];
	readonly recommendation?: string | undefined;
	readonly default?: string | undefined;
};

export function DecisionChoice({
	decision,
	disabled,
	pending,
	onChoose,
}: {
	readonly decision: Choosable;
	readonly disabled: boolean;
	readonly pending: boolean;
	/** Records the choice: an option's key, or the person's words. */
	readonly onChoose: (chosen: string) => Promise<boolean>;
}) {
	const { t } = useMessages(messages);
	const [custom, setCustom] = useState("");
	return (
		<div className={styles.choice}>
			<div className={styles.options}>
				{decision.options.map((option) => (
					<Button
						className={styles.option}
						data-tracker-option={option.key}
						disabled={disabled}
						hierarchy={option.key === decision.recommendation ? "primary" : "secondary"}
						key={option.key}
						onClick={() => void onChoose(option.key)}
						pending={pending}
					>
						{`${option.key}: ${option.label}${option.key === decision.recommendation ? ` (${t("recommended")})` : ""}${option.key === decision.default ? ` (${t("defaultOption")})` : ""}`}
					</Button>
				))}
			</div>
			{!disabled && (
				<form
					className={styles.answer}
					onSubmit={async (event) => {
						event.preventDefault();
						if (await onChoose(custom.trim())) setCustom("");
					}}
				>
					<Input
						aria-label={t("customAnswer")}
						className={styles.grow}
						onValueChange={setCustom}
						placeholder={t("customAnswer")}
						value={custom}
					/>
					<Button disabled={custom.trim() === ""} type="submit">
						{t("answer")}
					</Button>
				</form>
			)}
		</div>
	);
}
