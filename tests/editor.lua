-- Run from the repository root with nvim --headless -u NONE -l tests/editor.lua
local root = vim.fn.getcwd()
local binary = vim.fs.abspath(vim.env.PULSAR or "build/debug/pulsar")
vim.opt.runtimepath:prepend(root)
vim.cmd("filetype on")
vim.lsp.config("pulsar", { cmd = { binary, "lsp" }, root_dir = root })
vim.lsp.enable("pulsar")

local buf = vim.api.nvim_create_buf(true, false)
vim.api.nvim_set_current_buf(buf)
vim.api.nvim_buf_set_name(buf, root .. "/unsaved-pulsar-test.vita")
vim.bo[buf].filetype = "vita"
vim.api.nvim_buf_set_lines(buf, 0, -1, false, { "fn opened(){ broken(" })
local function wait_for(predicate, label)
  assert(vim.wait(8000, predicate, 20), label)
end
wait_for(function() return #vim.diagnostic.get(buf) > 0 end, "initial diagnostics")
local client = assert(vim.lsp.get_clients({ bufnr = buf, name = "pulsar" })[1])
local function first_symbol()
  local response = client:request_sync("textDocument/documentSymbol", {
    textDocument = { uri = vim.uri_from_bufnr(buf) },
  }, 2000, buf)
  return response and response.result and response.result[1] and response.result[1].name
end
assert(first_symbol() == "opened")
vim.api.nvim_buf_set_lines(buf, 0, -1, false, { "// 🌒", "fn edited(){}" })
wait_for(function() return #vim.diagnostic.get(buf) == 0 end, "diagnostics after unsaved edit")
assert(first_symbol() == "edited")
client:stop()
wait_for(function() return client:is_stopped() end, "shutdown")
print("Pulsar attached, diagnosed and updated the unsaved buffer")
