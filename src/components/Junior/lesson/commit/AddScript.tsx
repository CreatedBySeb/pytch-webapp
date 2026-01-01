import React from "react";
import { Trans, useTranslation } from "react-i18next";
import { LearnerTaskCommitAddScript } from "../../../../model/junior/jr-tutorial";
import { DisplayHatBlock } from "../../HatBlock";
import { InlineAddSomethingButton } from "../../AddSomethingButton";
import { DisplayScript } from "./ScriptDiff";
import { EventDescriptorKindOps } from "../../../../model/junior/structured-program";

// This is used to work around the fact that i18next assigns special significance
// to the ':' character and we need const types to type check the translation keys,
// but our event kind contains a ':'
type NormalizedEventKind<T extends string> = T extends `${infer L}:${infer R}` ? `${L}.${R}` : T;

export const AddScript: React.FC<LearnerTaskCommitAddScript> = ({
  path,
  event,
  codeText,
}) => {
  const { t } = useTranslation("tutorials");
  const { t: tIde } = useTranslation("ide");

  const actor = path.actor;
  const actorKind = actor.kind;

  const maybeProvideArgumentContent = EventDescriptorKindOps.hasArgument(
    event.kind
  ) && (
    <>
      <p>{t(`commit.add-script.fill-in-argument.${event.kind.replace(":", ".") as NormalizedEventKind<typeof event.kind>}`)}</p>
      <DisplayHatBlock
        actorKind={actorKind}
        event={event}
        variant="fully-specified"
      />
    </>
  );

  const maybeAddCodeContent = codeText !== "" && (
    <>
      <p>{t("commit.add-script.type-code")}</p>
      <DisplayScript {...{ actorKind, event, codeText }} />
    </>
  );

  const spriteName = actorKind === "sprite" ? actor.name : undefined;
  return (
    <div className="JrCommit Commit-AddScript">
      <p>
        <Trans
          ns="tutorials"
          i18nKey={`commit.add-script.select-and-add.${actorKind}`}
          values={{ spriteName }}
          components={{
            addButton: (
              <InlineAddSomethingButton
                what="script"
                label={tIde("scripts.action.add")}
              />
            ),
          }}
        />
      </p>

      <p>{t("commit.add-script.choose-hat-block")}</p>

      <DisplayHatBlock
        actorKind={actorKind}
        event={event}
        variant="kind-chosen"
      />

      {maybeProvideArgumentContent}

      <p>{t("commit.add-script.click-ok")}</p>

      {maybeAddCodeContent}
    </div>
  );
};
