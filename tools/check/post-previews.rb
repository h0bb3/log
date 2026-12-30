# Independent of the rendered homepage. Let Jekyll select published posts,
# including full timestamps, tie order, custom permalinks and URL escaping.
require 'jekyll'
require 'json'
require 'tmpdir'

Jekyll.logger.log_level = :error
Dir.mktmpdir('log-previews-') do |dest|
  config = Jekyll.configuration('source' => File.expand_path('../../docs', __dir__),
                                'destination' => dest, 'disable_disk_cache' => true, 'quiet' => true,
                                'future' => false, 'unpublished' => false, 'show_drafts' => false)
  site = Jekyll::Site.new(config)
  site.read
  filters = Liquid::Context.new({}, {}, { site: site })
  filters.add_filters(Jekyll::Filters)
  path = lambda do |value|
    next nil if value.empty?
    value.start_with?('/') || value.include?('://') ? value : filters.invoke('relative_url', value)
  end

  posts = site.site_payload['site'].posts.first(3).map do |post|
    image = post.data['image'].to_s.strip
    thumbnail = post.data['thumbnail'].to_s.strip
    if image.empty?
      # Legacy posts use the first rendered body image, before the layout adds Read next.
      Jekyll::Renderer.new(site, post).run
      image = post.content[/<img src="([^"]+)"/, 1].to_s.gsub('&amp;', '&')
    end
    # The home page's post tile shows the newest post's title and its whole description (t1522).
    description = filters.invoke('normalize_whitespace', filters.invoke('strip_html', post.data['description'].to_s))
    { path: filters.invoke('relative_url', post.url), card: path.call(thumbnail.empty? ? image : thumbnail),
      og: path.call(image), title: post.data['title'].to_s, description: description.empty? ? nil : description }
  end
  puts JSON.generate(origin: config.fetch('url'), posts: posts)
end
