export const inputTypes = {
  image: {
    label: "Single image",
    placeholder: "/path/to/image.jpg",
    hint: "Full path to one image on the server.",
  },
  directory: {
    label: "Image folder",
    placeholder: "/path/to/images",
    hint: "Runs all supported images in this folder and its subfolders.",
  },
  csv: {
    label: "CSV file",
    placeholder: "/path/to/data.csv",
    hint: "Requires an image_path column. Relative image paths are resolved from the CSV's folder.",
  },
  csv_dir: {
    label: "CSV folder",
    placeholder: "/path/to/csv_folder",
    hint: "Runs every CSV in this folder and its subfolders. Each CSV needs an image_path column.",
  },
  batch_config: {
    label: "Batch YAML",
    placeholder: "/path/to/batch.yaml",
    hint: "Runs the CSV files listed under csv_files in your batch YAML.",
  },
} as const;
export type InputType = keyof typeof inputTypes;

export type InputOptions = {
  cardType?: string;
  crop?: boolean;
  defaultLabel?: string | null;
};

export type SavedInput = InputOptions & {
  type: InputType;
  path: string;
  id?: string;
  label?: string;
};

export function readLegacyInputs(key: string): SavedInput[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(entries)
      ? entries.filter(
          (item) =>
            item &&
            Object.hasOwn(inputTypes, item.type) &&
            typeof item.path === "string",
        )
      : [];
  } catch {
    return [];
  }
}
