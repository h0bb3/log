#!/usr/bin/env bash
set -euo pipefail

check_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source_dir=$(cd -- "${1:-$check_dir/../../docs}" && pwd)
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/log-site-check.XXXXXX")
trap 'rm -rf -- "$build_dir"' EXIT

(
  cd -- "$source_dir"
  "$check_dir/jekyll.sh" build --baseurl /log --disable-disk-cache -d "$build_dir/site"
)

# Parse real YAML front matter, including unpublished/undated source files.
BUNDLE_GEMFILE="$check_dir/../../Gemfile" BUNDLE_FROZEN=true ruby -rbundler/setup -ryaml -rjson -rdate - "$source_dir" > "$build_dir/metadata.json" <<'RUBY'
source = ARGV.fetch(0)
config = YAML.safe_load_file(File.join(source, '_config.yml'), permitted_classes: [Date, Time], aliases: true)
comments = Hash.new { |hash, key| hash[key] = [] }
Dir.glob('**/*.{md,markdown,html}', base: source).sort.each do |relative|
  next if relative.split('/').any? { |part| ['_site', '.jekyll-cache', 'node_modules'].include?(part) }
  File.open(File.join(source, relative), 'r:bom|utf-8') do |file|
    next unless file.gets&.strip == '---'
    front_matter = +''
    file.each_line do |line|
      break if ['---', '...'].include?(line.strip)
      front_matter << line
    end
    metadata = YAML.safe_load(front_matter, permitted_classes: [Date, Time], aliases: true) || {}
    id = metadata['comments_id']&.to_s&.strip
    next if id.nil? || id.empty?
    id = id.to_i.to_s if id.match?(/\A\d+\z/)
    comments[id] << relative
  end
end
puts JSON.generate({ url: config.fetch('url'), duplicates: comments.select { |_, files| files.length > 1 } })
RUBY

# Full search archive and feed/sitemap selections (read only, no second render).
BUNDLE_GEMFILE="$check_dir/../../Gemfile" BUNDLE_FROZEN=true ruby -rbundler/setup \
  "$check_dir/site-metadata-model.rb" "$source_dir" "$build_dir/model.json"

status=0
python3 "$check_dir/site-links.py" "$build_dir/site" "$build_dir/metadata.json" || status=1
python3 "$check_dir/site-metadata-check.py" "$build_dir/site" "$build_dir/model.json" || status=1
python3 "$check_dir/read-next-check.py" "$build_dir/site" || status=1
python3 "$check_dir/feed-content.py" "$build_dir/site" || status=1
exit "$status"
