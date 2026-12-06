use serde_json::{Value, json};

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub(crate) enum Format {
    #[default]
    Plain,
    Markdown,
}

impl Format {
    pub(crate) fn from_capabilities(capabilities: &Value) -> Self {
        capabilities["textDocument"]["hover"]["contentFormat"]
            .as_array()
            .and_then(|formats| {
                formats.iter().find_map(|format| match format.as_str()? {
                    "markdown" => Some(Self::Markdown),
                    "plaintext" => Some(Self::Plain),
                    _ => None,
                })
            })
            .unwrap_or_default()
    }

    pub(crate) fn contents(self, label: &str, docs: &str) -> Value {
        if self == Self::Plain {
            let text = if docs.is_empty() {
                label.to_owned()
            } else {
                format!("{label}\n\n{docs}")
            };
            return json!({"kind":"plaintext", "value":text});
        }
        // A module import is valid Vita syntax and gets the same scopes as in the editor.
        let signature = label
            .strip_prefix("module ")
            .map(|path| format!("#{path};"));
        let signature = signature.as_deref().unwrap_or(label);
        let longest_ticks = signature
            .split(|ch| ch != '`')
            .map(str::len)
            .max()
            .unwrap_or(0);
        let fence = "`".repeat(3.max(longest_ticks + 1));
        let mut text = format!("{fence}vita\n{signature}\n{fence}");
        if !docs.is_empty() {
            text.push_str("\n\n---\n\n");
            // Source comments and paths are plain text, including Markdown punctuation.
            for (i, line) in docs.lines().enumerate() {
                if i > 0 {
                    text.push_str("  \n");
                }
                for ch in line.chars() {
                    match ch {
                        '&' => text.push_str("&amp;"),
                        '<' => text.push_str("&lt;"),
                        '>' => text.push_str("&gt;"),
                        '\\' | '`' | '*' | '_' | '{' | '}' | '[' | ']' | '#' | '|' | '!' | '~'
                        | '-' | '+' => {
                            text.push('\\');
                            text.push(ch);
                        }
                        _ => text.push(ch),
                    }
                }
            }
        }
        json!({"kind":"markdown", "value":text})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negotiates_in_client_order_and_defaults_to_plain() {
        for (formats, expected) in [
            (json!(["plaintext", "markdown"]), Format::Plain),
            (json!(["unknown", "markdown"]), Format::Markdown),
            (Value::Null, Format::Plain),
        ] {
            assert_eq!(
                Format::from_capabilities(
                    &json!({"textDocument":{"hover":{"contentFormat":formats}}})
                ),
                expected
            );
        }
    }

    #[test]
    fn keeps_source_and_documentation_inside_their_sections() {
        let value = Format::Markdown.contents(
            "fn tick(s: str = \"\x60\x60\x60\")",
            "[link](command:go)\n<tag>",
        );
        assert!(value["value"].as_str().unwrap().starts_with("````vita\n"));
        assert!(
            value["value"]
                .as_str()
                .unwrap()
                .ends_with("\\[link\\](command:go)  \n&lt;tag&gt;")
        );
    }
}
