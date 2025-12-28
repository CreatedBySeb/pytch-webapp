import { clipArtGallery, IClipArtGallery } from "./clipart-gallery";
import {
  NavigationRequestQueue,
  navigationRequestQueue,
} from "./navigation-request-queue";
import { IProjectCollection, projectCollection } from "./projects";
import {
  errorReportList,
  ideLayout,
  IErrorReportList,
  IIDELayout,
  IPlainTextPane,
  IUserConfirmations,
  standardOutputPane,
  userConfirmations,
} from "./ui";

import {
  EditState as JrEditState,
  editState as jrEditState,
} from "./junior/edit-state";

import { ActionCreator, Actions, State, ThunkCreator } from "easy-peasy";
import {
  demoFromZipfileURL,
  IDemoFromZipfileURL,
} from "./demo-from-zipfile-url";
import { IReloadServer, reloadServer } from "./live-reload";
import { activeProject, IActiveProject } from "./project";
import {
  projectFromSpecimenFlow,
  ProjectFromSpecimenFlow,
} from "./project-from-specimen";
import { ITutorialCollection, tutorialCollection } from "./tutorials";
import { IUserTextInput, userTextInput } from "./user-text-input";
import { IVariableWatchers, variableWatchers } from "./variable-watchers";

import {
  GoogleDriveIntegration,
  googleDriveIntegration,
} from "./google-drive-import-export";
import { I18nContextState, i18nContextState } from "./i18n";
import {
  StandalonePlayDemoState,
  standalonePlayDemoState,
} from "./standalone-play-demo";

import { useStoreActions, useStoreState } from "../store";
import { devices, Devices } from "./devices";
import { discoverableDemos, IDiscoverableDemos } from "./discoverable-demos";

export interface IPytchAppModel {
  navigationRequestQueue: NavigationRequestQueue;
  projectCollection: IProjectCollection;
  activeProject: IActiveProject;
  tutorialCollection: ITutorialCollection;
  ideLayout: IIDELayout;
  jrEditState: JrEditState;
  userConfirmations: IUserConfirmations;
  standardOutputPane: IPlainTextPane;
  errorReportList: IErrorReportList;
  reloadServer: IReloadServer;
  userTextInput: IUserTextInput;
  variableWatchers: IVariableWatchers;
  demoFromZipfileURL: IDemoFromZipfileURL;
  projectFromSpecimenFlow: ProjectFromSpecimenFlow;
  clipArtGallery: IClipArtGallery;
  googleDriveImportExport: GoogleDriveIntegration;
  standalonePlayDemoState: StandalonePlayDemoState;
  i18nContextState: I18nContextState;
  discoverableDemos: IDiscoverableDemos;
  devices: Devices;
}

export type PytchAppModelActions = Actions<IPytchAppModel>;

export const pytchAppModel: IPytchAppModel = {
  navigationRequestQueue,
  projectCollection,
  activeProject,
  tutorialCollection,
  ideLayout,
  jrEditState,
  userConfirmations,
  standardOutputPane,
  errorReportList,
  reloadServer,
  userTextInput,
  variableWatchers,
  demoFromZipfileURL,
  projectFromSpecimenFlow,
  clipArtGallery,
  googleDriveImportExport: googleDriveIntegration,
  standalonePlayDemoState,
  i18nContextState,
  discoverableDemos,
  devices,
};

export function useFlowState<ResultT>(
  flowMapper: (flows: State<IUserConfirmations>) => ResultT
) {
  return useStoreState((state) => flowMapper(state.userConfirmations));
}

export function useFlowActions<ResultT>(
  flowMapper: (flows: Actions<IUserConfirmations>) => ResultT
) {
  return useStoreActions((actions) => flowMapper(actions.userConfirmations));
}

type HasRunActionOrThunk<RunArgsT> = {
  run: ActionCreator<RunArgsT> | ThunkCreator<RunArgsT, void>;
};

export function useRunFlow<RunArgsT>(
  flowMapper: (
    flows: Actions<IUserConfirmations>
  ) => HasRunActionOrThunk<RunArgsT>
) {
  return useStoreActions(
    (actions) => flowMapper(actions.userConfirmations).run
  );
}
