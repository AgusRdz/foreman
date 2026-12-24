# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.14"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.14/foreman-darwin-arm64.tar.gz"
      sha256 "63c49f21f18144871c0d44c58c4cd267cbee9fc74a81e28c2be1096e47628b8c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.14/foreman-darwin-x64.tar.gz"
      sha256 "f1f3a58092e7ab95859e97304553db146072a8453a964006cb25e4e0c13b7ddb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.14/foreman-linux-arm64.tar.gz"
      sha256 "68c6d581522736e71f34812e45b1ff5999f7c0506ba45e06d3f630f3d4226539"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.14/foreman-linux-x64.tar.gz"
      sha256 "ed6cf4ba08306252dd92df1af874db24f7dcaddcfe86665b645f90e6f3f0496e"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
