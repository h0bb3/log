# Read the Jekyll source once to model the search archive and metadata.
# Mirror the selection rules of jekyll-feed 0.18.0 and jekyll-sitemap 1.4.0.
require 'jekyll'
require 'json'
require 'pathname'
require 'tmpdir'

source, output = ARGV.fetch(0), ARGV.fetch(1)
Jekyll.logger.log_level = :error
Dir.mktmpdir('log-site-model-') do |unused|
  config = Jekyll.configuration('source' => source, 'destination' => unused, 'baseurl' => '/log',
                                'disable_disk_cache' => true, 'quiet' => true)
  site = Jekyll::Site.new(config)
  site.reset
  site.read
  url = site.config['url'].to_s
  baseurl = site.config['baseurl'].to_s.chomp('/')
  # Apply Jekyll's URL escaping (including Unicode permalinks) and build
  # timezone without rendering any templates.
  filters = Liquid::Context.new({}, {}, { site: site })
  filters.add_filters(Jekyll::Filters)
  absolute = ->(path) { filters.invoke('absolute_url', path) }
  output_path = ->(item) { Pathname(item.destination(site.dest)).relative_path_from(Pathname(site.dest)).to_s }
  excluded = ->(item) { item.data['sitemap'] == false }

  feed = site.config['feed'] || {}
  # Search covers the full set of published posts, independent of the feed
  # plugin and its posts_limit. site.read already applies publication dates.
  posts = site.posts.docs.reject { |post| post.data['draft'] && !site.show_drafts }
  registered = (site.data['series'] || {}).select { |_, entry| entry['name'] }
  search_posts = posts.map do |post|
    { url: filters.invoke('relative_url', post.url), path: output_path.(post),
      date: filters.invoke('date_to_xmlschema', post.date), tags: post.data['tags'],
      series: registered.key?(post.data['series']) ? post.data['series'] : nil }
  end
  sitemap = []
  hidden = []
  site.collections.each_value do |collection|
    next if collection.metadata['output'] == false
    collection.docs.each do |doc|
      (excluded.(doc) ? hidden : sitemap) << absolute.(doc.url.sub('/index.html', '/'))
    end
  end
  # SiteDrop#html_pages, which jekyll-sitemap iterates.
  site.pages.select { |page| page.html? || page.url.end_with?('/') }.each do |page|
    target = excluded.(page) || page.url == '/404.html' ? hidden : sitemap
    target << absolute.(page.url.sub('/index.html', '/'))
  end
  site.static_files.each do |file|
    next unless %w[.htm .html .xhtml .pdf].include?(file.extname)
    next if file.name == '404.html'
    (excluded.(file) ? hidden : sitemap) << absolute.(file.relative_path.sub('/index.html', '/'))
  end
  rendered = (site.pages + site.documents).select { |item| item.write? && %w[.html .htm].include?(item.output_ext) }.map do |item|
    { path: output_path.(item), url: absolute.(item.url), layout: !item.data['layout'].to_s.empty? }
  end

  # Only check feed and sitemap when their plugins are enabled.
  plugins = Array(site.config['plugins'])
  File.write(output, JSON.generate(
    url: url, baseurl: baseurl, search_posts: search_posts,
    feed: plugins.include?('jekyll-feed') && { path: '/' + (feed['path'] || 'feed.xml').sub(%r{\A/+}, ''), limit: (feed['posts_limit'] || 10).to_i,
            posts: posts.map { |post| { url: absolute.(post.url), date: post.date.xmlschema } } },
    sitemap: plugins.include?('jekyll-sitemap') && { expected: sitemap, excluded: hidden },
    rendered: rendered
  ))
end
